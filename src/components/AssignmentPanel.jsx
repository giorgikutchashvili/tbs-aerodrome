import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, Search, Plane, AlertTriangle, Ban, Calendar, Lock, ChevronDown, Plus, Check, Clock } from 'lucide-react'
import { db } from '../firebase/config'
import { collection, getDocs, addDoc } from 'firebase/firestore'
import { addAssignment, removeAssignment } from '../firebase/firestore'
import {
  findConflicts, findCompatibleStands, findFreeWindows, slotId, todayStr,
  timeToMin, minToTime, nowMin, buildTimeline,
} from '../utils/timeSlots'
import { STANDS_CONFIG, resolveBlocks } from '../data/standsConfig'

const STATUS_COLOR = {
  free:'rgba(34,197,94,0.85)', occupied:'rgba(239,68,68,0.85)',
  scheduled:'rgba(234,179,8,0.85)', blocked:'rgba(107,114,128,0.85)',
  violation:'rgba(249,115,22,0.85)',
}
const STATUS_LABEL = { free:'Free', occupied:'Occupied', scheduled:'Scheduled', blocked:'Blocked', violation:'Violation' }
const CAT_COLOR = { A:'#94a3b8', B:'#60a5fa', C:'#34d399', D:'#fbbf24', E:'#f87171', F:'#c084fc' }
const BLOCK_REASONS = ['Maintenance', 'FOD', 'Equipment', 'Weather', 'NOTAM', 'Other']

function groundMin(arr, dep) {
  if (!arr || !dep) return null
  const p1 = arr.split(':').map(Number), p2 = dep.split(':').map(Number)
  if (p1.some(isNaN) || p2.some(isNaN)) return null
  let d = (p2[0]*60+p2[1]) - (p1[0]*60+p1[1]); if (d<0) d+=1440; return d
}
function addMin(t, m) {
  if (!t) return ''; const p = t.split(':').map(Number); if (p.some(isNaN)) return ''
  const tot = p[0]*60+p[1]+m
  return `${String(Math.floor(tot/60)%24).padStart(2,'0')}:${String(tot%60).padStart(2,'0')}`
}
function catOk(cls, cats) {
  if (!cls || !cats || !Array.isArray(cats) || !cats.length) return true
  return cats.includes(cls)
}

// ── Dropdown with proper click handling ────────────────────
function Dropdown({ placeholder, items, value, onChange, renderItem, renderSelected, filterFn, maxResults = 20, footer }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const wrapRef = useRef(null)

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h, true)
    return () => document.removeEventListener('mousedown', h, true)
  }, [open])

  const list = useMemo(() => {
    const all = items || []
    if (!q.trim()) return all.slice(0, maxResults)
    return all.filter(i => filterFn(i, q.toLowerCase())).slice(0, maxResults)
  }, [items, q, filterFn, maxResults])

  // Selected state: show chip
  if (value) return (
    <div style={{ background:'#161b22', border:'1px solid rgba(255,255,255,0.15)', borderRadius:6,
                  padding:'8px 12px', color:'#e6edf3', fontSize:13, cursor:'pointer',
                  display:'flex', alignItems:'center', justifyContent:'space-between' }}>
      <div style={{ flex:1, minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
        {renderSelected(value)}
      </div>
      <button onClick={(e) => { e.stopPropagation(); onChange(null); setQ(''); setOpen(true) }}
        style={{ background:'none', border:'none', color:'#7d8590', cursor:'pointer', padding:2, marginLeft:8, flexShrink:0 }}>
        <X size={14} />
      </button>
    </div>
  )

  // Open state: search + list
  return (
    <div ref={wrapRef} style={{ position:'relative' }}>
      <div style={{ position:'relative' }}>
        <Search size={14} style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#484f58', pointerEvents:'none' }} />
        <input value={q}
          onChange={e => { setQ(e.target.value); if (!open) setOpen(true) }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          style={{ width:'100%', boxSizing:'border-box', background:'#161b22',
                   border:'1px solid rgba(255,255,255,0.15)', borderRadius:6,
                   padding:'8px 12px 8px 32px', color:'#e6edf3', fontSize:13, outline:'none' }}
          onKeyDown={e => { if (e.key==='Escape') { setOpen(false); setQ('') } }} />
      </div>
      {open && (
        <div style={{ position:'absolute', top:'100%', left:0, right:0, zIndex:50,
                      background:'#161b22', border:'1px solid rgba(255,255,255,0.15)', borderRadius:6,
                      marginTop:4, maxHeight:240, overflowY:'auto',
                      boxShadow:'0 8px 32px rgba(0,0,0,0.6)' }}>
          {list.length === 0 && (
            <div style={{ padding:'10px 12px', fontSize:12, color:'#484f58' }}>No results</div>
          )}
          {list.map((item, i) => (
            <div key={i}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); onChange(item); setOpen(false); setQ('') }}
              style={{ padding:'8px 12px', cursor:'pointer', fontSize:13, color:'#e6edf3',
                       borderBottom: i < list.length-1 ? '1px solid rgba(255,255,255,0.04)' : 'none' }}
              onMouseEnter={e => e.currentTarget.style.background='#1c2128'}
              onMouseLeave={e => e.currentTarget.style.background='transparent'}>
              {renderItem(item)}
            </div>
          ))}
          {footer}
        </div>
      )}
    </div>
  )
}

// ── Panel ──────────────────────────────────────────────────
export default function AssignmentPanel({
  stand, stands, onClose, onUpdateStand, onSelectStand, now,
  // Optional overrides: when set (simulation mode), writes go here instead of live
  addAssignmentFn, removeAssignmentFn,
}) {
  const addAssignmentImpl = addAssignmentFn || addAssignment
  const removeAssignmentImpl = removeAssignmentFn || removeAssignment
  const [fsAirlines, setFsAirlines] = useState([])
  const [fsAircraft, setFsAircraft] = useState([])
  const [fsFlights, setFsFlights] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [toast, setToast] = useState(null)

  const [selAirline, setSelAirline] = useState(null)
  const [selAircraft, setSelAircraft] = useState(null)
  const [selFlight, setSelFlight] = useState(null)
  const [manualFlight, setManualFlight] = useState(false)
  const [flightNo, setFlightNo] = useState('')
  const [route, setRoute] = useState('')
  const [arrTime, setArrTime] = useState('')
  const [depTime, setDepTime] = useState('')
  const [assignType, setAssignType] = useState('active')
  const [catWarning, setCatWarning] = useState(false)
  const [showBlock, setShowBlock] = useState(false)
  const [newAirline, setNewAirline] = useState(false)
  const [newAlName, setNewAlName] = useState('')
  const [newAlCode, setNewAlCode] = useState('')
  // Inline "add flight while creating airline" form
  const [newFlOpen, setNewFlOpen] = useState(false)
  const [newFlNo, setNewFlNo] = useState('')
  const [newFlRoute, setNewFlRoute] = useState('')
  const [newFlArr, setNewFlArr] = useState('')
  const [newFlDep, setNewFlDep] = useState('')
  const [newFlDays, setNewFlDays] = useState([])

  // Load Firestore data
  useEffect(() => {
    let dead = false
    ;(async () => {
      try {
        const [alS, acS, flS] = await Promise.all([
          getDocs(collection(db, 'airlines')),
          getDocs(collection(db, 'aircraftTypes')),
          getDocs(collection(db, 'flights')),
        ])
        if (dead) return
        const al = []; alS.forEach(d => al.push({ ...d.data(), _id: d.id }))
        al.sort((a,b) => (a.name||'').localeCompare(b.name||''))
        const ac = []; acS.forEach(d => ac.push({ ...d.data(), _id: d.id }))
        ac.sort((a,b) => (a.icaoCode||'').localeCompare(b.icaoCode||''))
        const fl = []; flS.forEach(d => fl.push({ ...d.data(), _id: d.id }))
        setFsAirlines(al); setFsAircraft(ac); setFsFlights(fl); setLoaded(true)
      } catch(e) { console.error('Panel load error:', e); setLoaded(true) }
    })()
    return () => { dead = true }
  }, [])

  // Toast auto-dismiss
  useEffect(() => { if (toast) { const t = setTimeout(()=>setToast(null), 3000); return ()=>clearTimeout(t) } }, [toast])

  const col = STATUS_COLOR[stand.status]
  const f = stand.flight
  const cats = stand.categories || [stand.category || 'C']
  const canAssign = stand.status === 'free' || stand.status === 'scheduled'

  // Flights for selected airline
  const airlineFlights = useMemo(() => {
    if (!selAirline) return []
    const code = (selAirline.code || '').toUpperCase()
    const name = (selAirline.name || '').toUpperCase()
    return fsFlights.filter(fl => {
      const prefix = (fl.flightNo || '').split(/\s/)[0].toUpperCase()
      const alName = (fl.airline || '').toUpperCase()
      return prefix === code || alName.includes(name) || alName.includes(code)
    })
  }, [selAirline, fsFlights])

  // Aircraft class + compatibility
  const acClass = selAircraft ? (selAircraft.class || '') : ''
  const compatible = acClass ? catOk(acClass, cats) : true

  // Ground time
  const gm = groundMin(arrTime, depTime)
  const freeAt = depTime ? addMin(depTime, 15) : ''
  const existGm = f?.eta && f?.etd ? groundMin(f.eta, f.etd) : null
  const existFreeAt = f?.etd ? addMin(f.etd, 15) : ''

  // Time-aware compatible stands
  const recs = useMemo(() => {
    if (!acClass || !stands) return { free:[], soonFree:[], conflicting:[] }
    if (!arrTime || !depTime) {
      // No time selected yet: just filter by category
      const free = stands.filter(s => s.id !== stand.id && s.status === 'free' && catOk(acClass, s.categories || []))
      return { free: free.slice(0,12), soonFree:[], conflicting:[] }
    }
    return findCompatibleStands(stands, acClass, arrTime, depTime, stand.id)
  }, [acClass, stands, stand.id, arrTime, depTime])

  // Progress bar
  const pct = useMemo(() => {
    if (stand.status !== 'occupied' || !f?.eta || !f?.etd) return 0
    const p1 = f.eta.split(':').map(Number), p2 = f.etd.split(':').map(Number)
    if (p1.some(isNaN) || p2.some(isNaN)) return 0
    const a = p1[0]*60+p1[1]; let d = p2[0]*60+p2[1]; if(d<=a)d+=1440
    const tot=d-a; if(tot<=0)return 0; let el=now.getHours()*60+now.getMinutes()-a; if(el<-720)el+=1440; if(el<0)return 0
    return Math.min(100, Math.max(0, (el/tot)*100))
  }, [stand.status, f, now])
  const pctCol = pct<70?'#22c55e':pct<90?'#eab308':'#ef4444'

  // Handlers
  const handleFlightSelect = useCallback((fl) => {
    setSelFlight(fl); setManualFlight(false)
    setFlightNo(fl.flightNo || '')
    setRoute(fl.route || '')
    if (fl.arrival) setArrTime(fl.arrival)
    if (fl.departure) setDepTime(fl.departure)
  }, [])

  // ── Conflict check (live as times change) ──
  const conflicts = useMemo(() => {
    if (!arrTime || !depTime) return []
    return findConflicts(stand.assignments || [], { eta: arrTime, etd: depTime })
  }, [stand.assignments, arrTime, depTime])

  const handleAssign = useCallback(async (force) => {
    if (!selAircraft) { setToast({t:'error',m:'Aircraft type is required'}); return }
    if (!force && !compatible) { setCatWarning(true); return }
    if (!force && conflicts.length > 0) {
      setToast({t:'error',m:`Time conflict with ${conflicts[0].callsign || conflicts[0].flightNo || 'existing slot'}`}); return
    }
    setCatWarning(false)
    const isV = !catOk(acClass, cats)
    const slot = {
      id: slotId(),
      callsign: flightNo || '',
      aircraft: selAircraft.icaoCode || '',
      aircraftName: selAircraft.description || '',
      aircraftCategory: acClass,
      airline: selAirline ? (selAirline.name || selAirline._text || '') : '',
      airlineCode: selAirline ? (selAirline.code || '') : '',
      route: route || '',
      eta: arrTime || '',
      etd: depTime || '',
      date: todayStr(),
      status: assignType === 'active' ? 'active' : 'scheduled',
      type: assignType === 'active' ? 'occupied' : 'scheduled',
      isViolation: isV,
      assignedAt: new Date().toISOString(),
    }
    try {
      await addAssignmentImpl(stand.id, slot)
      setToast({t:'success', m:`Assigned to Stand ${stand.name}`})
      setTimeout(onClose, 400)
    } catch (e) {
      console.error('Assign failed:', e)
      setToast({t:'error', m: 'Failed to save: ' + (e.message || 'Unknown error')})
    }
  }, [selAircraft, selAirline, compatible, conflicts, acClass, cats, assignType, flightNo, route, arrTime, depTime, stand, onClose, addAssignmentImpl])

  const handleRemoveSlot = useCallback(async (assignmentId) => {
    try {
      await removeAssignmentImpl(stand.id, assignmentId)
      setToast({t:'success', m:'Assignment removed'})
    } catch (e) {
      setToast({t:'error', m:'Failed to remove'})
    }
  }, [stand.id])

  const handleRemoveAll = useCallback(async () => {
    // Clear all assignments = set stand to free
    onUpdateStand({ ...stand, status: 'free', flight: null, assignments: [] }, true)
  }, [stand, onUpdateStand])

  const handleBlock = (r) => {
    onUpdateStand({ ...stand, status: 'blocked', flight: { note: r } }, false)
    setShowBlock(false)
  }
  const handleUnblock = () => {
    onUpdateStand({ ...stand, status: 'free', flight: null, assignments: [] }, false)
  }

  const resetNewAirlineForm = () => {
    setNewAirline(false)
    setNewAlName(''); setNewAlCode('')
    setNewFlOpen(false); setNewFlNo(''); setNewFlRoute('')
    setNewFlArr(''); setNewFlDep(''); setNewFlDays([])
  }

  const handleNewAirline = async (includeFlight) => {
    if (!newAlName.trim() || !newAlCode.trim()) return
    const al = { code: newAlCode.trim().toUpperCase(), name: newAlName.trim(), country: '' }
    if (includeFlight && !newFlNo.trim()) {
      setToast({ t: 'error', m: 'Flight number is required' }); return
    }
    try {
      await addDoc(collection(db, 'airlines'), al)
      setFsAirlines(p => [...p, al].sort((a, b) => a.name.localeCompare(b.name)))

      let savedFlight = null
      if (includeFlight && newFlNo.trim()) {
        const fl = {
          flightNo: newFlNo.trim(),
          airline: al.name,
          route: newFlRoute.trim(),
          arrival: newFlArr || '',
          departure: newFlDep || '',
          ...(newFlDays.length ? { days: newFlDays } : {}),
        }
        const ref = await addDoc(collection(db, 'flights'), fl)
        savedFlight = { ...fl, _id: ref.id }
        setFsFlights(p => [...p, savedFlight])
      }

      setSelAirline(al)
      if (savedFlight) handleFlightSelect(savedFlight)
      resetNewAirlineForm()
      setToast({ t: 'success', m: savedFlight ? 'Airline + flight saved' : 'Airline saved' })
    } catch (e) {
      setToast({ t: 'error', m: 'Failed to save: ' + (e.message || '') })
    }
  }

  const hdr = {
    fontSize: 10, color: '#64748b', textTransform: 'uppercase',
    letterSpacing: 1.2, fontWeight: 700, marginBottom: 10,
  }
  const inp = {
    width: '100%', boxSizing: 'border-box',
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 8, padding: '9px 12px',
    color: '#e6edf3', fontSize: 13, outline: 'none',
    transition: 'border-color 0.15s, box-shadow 0.15s',
  }
  const lbl = { fontSize: 11, color: '#94a3b8', marginBottom: 6, display: 'block', fontWeight: 500 }

  return createPortal(
    <div data-panel="1"
      onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={{ position:'fixed', top:0, right:0, width:380, height:'100vh', zIndex:1000,
               background:'#0d1117', borderLeft:'1px solid rgba(255,255,255,0.1)', borderRight:'none',
               display:'flex', flexDirection:'column', boxShadow:'-4px 0 24px rgba(0,0,0,0.5)',
               animation:'panelSlideIn 0.25s ease-out', pointerEvents:'all', overflow:'hidden' }}>

      {/* Header — gradient dark blue */}
      <div style={{
        padding: '16px 18px 14px',
        background: 'linear-gradient(135deg, #0d1b2a 0%, #1a2744 100%)',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Plane size={16} color="#93c5fd" style={{ flexShrink: 0 }} />
            <span style={{ fontSize: 20, fontWeight: 700, color: '#fff',
                           letterSpacing: 0.3, whiteSpace: 'nowrap',
                           overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Stand {stand.name}
            </span>
          </div>
          <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClose() }}
            style={{
              padding: 7, borderRadius: 8, background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.1)', color: '#cbd5e1', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}>
            <X size={16} />
          </button>
        </div>

        {/* Badge row: categories + PBB + status pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginTop: 10 }}>
          {cats.map(c => {
            const cc = CAT_COLOR[c] || '#94a3b8'
            return (
              <span key={c} style={{
                fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10,
                background: `${cc}22`, color: cc, border: `1px solid ${cc}55`,
                letterSpacing: 0.3,
              }}>{c}</span>
            )
          })}
          {stand.hasPBB && (
            <span style={{
              fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10,
              background: 'rgba(6,182,212,0.15)', color: '#06b6d4',
              border: '1px solid rgba(6,182,212,0.45)', letterSpacing: 0.3,
            }}>PBB</span>
          )}
          <span style={{
            fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10,
            background: `${col}22`, color: col, border: `1px solid ${col}55`,
            letterSpacing: 0.3,
            display: 'inline-flex', alignItems: 'center', gap: 4,
          }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: col }} />
            {STATUS_LABEL[stand.status]}
          </span>
        </div>
        {stand.apron && (
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 6 }}>{stand.apron}</div>
        )}
      </div>

      {/* Body */}
      <div className="tbs-panel-scroll" style={{ flex:1, overflowY:'auto', padding:16, display:'flex', flexDirection:'column', gap:16 }}>

        {/* ═══ TIMELINE TODAY ═══ */}
        {(stand.assignments || []).length > 0 && (
          <TimelineToday
            assignments={stand.assignments}
            now={now}
            onRemove={handleRemoveSlot}
          />
        )}

        {canAssign && (
          <div>
            <div style={hdr}>Assign Aircraft</div>

            {/* Airline */}
            <div style={{ marginBottom:10 }}>
              <label style={lbl}>Airline</label>
              {!newAirline ? (<>
                <Dropdown placeholder={loaded?'Search airline...':'Loading airlines...'} items={fsAirlines} value={selAirline}
                  onChange={v => { setSelAirline(v); setSelFlight(null); setManualFlight(false); setFlightNo(''); setRoute(''); setArrTime(''); setDepTime('') }}
                  filterFn={(i,q) => (i.code||'').toLowerCase().includes(q)||(i.name||'').toLowerCase().includes(q)}
                  renderItem={i => <span><strong style={{color:'#388bfd'}}>{i.code}</strong> {i.name}</span>}
                  renderSelected={i => <span><strong style={{color:'#388bfd'}}>{i.code||i._text}</strong> {i.name||''}</span>}
                  footer={<div onMouseDown={(e)=>{e.preventDefault();setNewAirline(true)}} style={{padding:'8px 12px',cursor:'pointer',fontSize:12,color:'#388bfd',borderTop:'1px solid rgba(255,255,255,0.06)',display:'flex',alignItems:'center',gap:4}}
                    onMouseEnter={e=>e.currentTarget.style.background='#1c2128'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                    <Plus size={12}/> Create new airline</div>} />
              </>) : (
                <div style={{ background:'#161b22', border:'1px solid rgba(56,189,248,0.2)', borderRadius:6, padding:10 }}>
                  <div style={{ fontSize: 10, color: '#388bfd', fontWeight: 700, letterSpacing: 1.2,
                                textTransform: 'uppercase', marginBottom: 8 }}>New Airline</div>
                  <input value={newAlName} onChange={e=>setNewAlName(e.target.value)}
                         placeholder="Name" style={{...inp, marginBottom: 6}} />
                  <input value={newAlCode} onChange={e=>setNewAlCode(e.target.value)}
                         placeholder="IATA code" style={{...inp, marginBottom: 10}} />

                  {/* Collapsible optional-flight section */}
                  <button type="button" onClick={() => setNewFlOpen(v => !v)}
                          style={{
                            width: '100%', padding: '6px 10px', borderRadius: 6, marginBottom: 8,
                            background: 'rgba(255,255,255,0.03)', border: '1px dashed rgba(255,255,255,0.12)',
                            color: '#94a3b8', cursor: 'pointer', fontSize: 11, fontWeight: 600,
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Plus size={11} style={{ transform: newFlOpen ? 'rotate(45deg)' : 'none', transition: 'transform 0.15s' }} />
                      Add Flight (optional)
                    </span>
                    <ChevronDown size={11} style={{ transform: newFlOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                  </button>

                  {newFlOpen && (
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 10, color: '#388bfd', fontWeight: 700, letterSpacing: 1.2,
                                    textTransform: 'uppercase', marginBottom: 6 }}>Add Flight</div>
                      <input value={newFlNo} onChange={e => setNewFlNo(e.target.value)}
                             placeholder="Flight No — e.g. TK376/7"
                             style={{ ...inp, marginBottom: 6 }} />
                      <input value={newFlRoute} onChange={e => setNewFlRoute(e.target.value)}
                             placeholder="Route — e.g. IST-TBS-IST"
                             style={{ ...inp, marginBottom: 6 }} />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
                        <input type="time" value={newFlArr}
                               onChange={e => setNewFlArr(e.target.value)} style={inp} />
                        <input type="time" value={newFlDep}
                               onChange={e => setNewFlDep(e.target.value)} style={inp} />
                      </div>
                      <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 500, marginBottom: 4 }}>Days</div>
                      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', marginBottom: 4 }}>
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => {
                          const on = newFlDays.includes(d)
                          return (
                            <button key={d} type="button" onClick={() => {
                              setNewFlDays(prev => on ? prev.filter(x => x !== d) : [...prev, d])
                            }} style={{
                              padding: '3px 8px', fontSize: 10, borderRadius: 4, cursor: 'pointer',
                              border: on ? '1px solid rgba(56,189,248,0.5)' : '1px solid rgba(255,255,255,0.1)',
                              background: on ? 'rgba(56,189,248,0.18)' : 'transparent',
                              color: on ? '#38bdf8' : '#94a3b8',
                              fontWeight: 600,
                            }}>{d}</button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Buttons */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {newFlOpen && (
                      <button type="button" onClick={() => handleNewAirline(true)}
                              disabled={!newAlName.trim() || !newAlCode.trim() || !newFlNo.trim()}
                              style={{
                                flex: 1, minWidth: 130, padding: '7px 10px', borderRadius: 6,
                                background: '#388bfd', color: '#fff', border: 'none',
                                cursor: 'pointer', fontSize: 11, fontWeight: 600,
                                opacity: (!newAlName.trim() || !newAlCode.trim() || !newFlNo.trim()) ? 0.5 : 1,
                              }}>Save Airline &amp; Flight</button>
                    )}
                    <button type="button" onClick={() => handleNewAirline(false)}
                            disabled={!newAlName.trim() || !newAlCode.trim()}
                            style={{
                              flex: 1, padding: '7px 10px', borderRadius: 6,
                              background: newFlOpen ? 'rgba(56,189,248,0.15)' : '#388bfd',
                              color: newFlOpen ? '#38bdf8' : '#fff',
                              border: newFlOpen ? '1px solid rgba(56,189,248,0.25)' : 'none',
                              cursor: 'pointer', fontSize: 11,
                              fontWeight: newFlOpen ? 500 : 600,
                              opacity: (!newAlName.trim() || !newAlCode.trim()) ? 0.5 : 1,
                            }}>Save Airline Only</button>
                    <button type="button" onClick={resetNewAirlineForm} style={{
                      padding: '7px 10px', borderRadius: 6, background: '#484f58',
                      color: '#e6edf3', border: 'none', cursor: 'pointer', fontSize: 11,
                    }}>Cancel</button>
                  </div>
                </div>
              )}
            </div>

            {/* Flight selector (after airline selected) */}
            {selAirline && !selFlight && !manualFlight && (
              <div style={{ marginBottom:10 }}>
                <label style={lbl}>Select Flight</label>
                {airlineFlights.length > 0 ? (
                  <Dropdown placeholder="Search flight number..."
                    items={airlineFlights} value={null} maxResults={30}
                    onChange={handleFlightSelect}
                    filterFn={(i,q) => (i.flightNo||'').toLowerCase().includes(q)||(i.route||'').toLowerCase().includes(q)}
                    renderItem={i => (
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
                        <strong style={{color:'#e6edf3'}}>{i.flightNo}</strong>
                        <span style={{fontSize:11,color:'#7d8590'}}>{i.route}</span>
                        <span style={{fontSize:11,color:'#484f58'}}>{i.arrival||'--:--'}/{i.departure||'--:--'}</span>
                      </div>
                    )}
                    renderSelected={i => <span>{i.flightNo}</span>}
                    footer={<div onMouseDown={(e)=>{e.preventDefault();setManualFlight(true)}} style={{padding:'8px 12px',cursor:'pointer',fontSize:12,color:'#388bfd',borderTop:'1px solid rgba(255,255,255,0.06)'}}
                      onMouseEnter={e=>e.currentTarget.style.background='#1c2128'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                      Enter manually</div>}
                  />
                ) : (
                  <div>
                    <div style={{padding:'8px 12px',fontSize:12,color:'#484f58',background:'#161b22',borderRadius:6,marginBottom:6}}>No flights found for {selAirline.code}</div>
                    <button onClick={()=>setManualFlight(true)} style={{fontSize:12,color:'#388bfd',background:'none',border:'none',cursor:'pointer'}}>Enter manually</button>
                  </div>
                )}
              </div>
            )}

            {/* Selected flight chip */}
            {selFlight && (
              <div style={{ marginBottom:10 }}>
                <label style={lbl}>Flight</label>
                <div style={{ background:'#161b22', border:'1px solid rgba(255,255,255,0.15)', borderRadius:6,
                              padding:'8px 12px', fontSize:13, color:'#e6edf3', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <span><strong>{selFlight.flightNo}</strong> <span style={{color:'#7d8590',fontSize:12}}>{selFlight.route}</span></span>
                  <button onClick={() => { setSelFlight(null); setFlightNo(''); setRoute(''); setArrTime(''); setDepTime('') }}
                    style={{background:'none',border:'none',color:'#7d8590',cursor:'pointer',padding:2}}><X size={14}/></button>
                </div>
              </div>
            )}

            {/* Aircraft Type */}
            <div style={{ marginBottom:10 }}>
              <label style={lbl}>Aircraft Type</label>
              <Dropdown placeholder={loaded?'Search ICAO, IATA, or name...':'Loading...'} items={fsAircraft}
                value={selAircraft} maxResults={20}
                onChange={v => { setSelAircraft(v); setCatWarning(false) }}
                filterFn={(i,q) => (i.icaoCode||'').toLowerCase().includes(q)||(i.iataCode||'').toLowerCase().includes(q)||(i.description||'').toLowerCase().includes(q)}
                renderItem={i => {
                  const c = i.class||''
                  return <span><strong style={{color:CAT_COLOR[c]||'#e6edf3'}}>{i.icaoCode}</strong> <span style={{fontSize:12}}>{i.description}</span>{c&&<span style={{color:'#484f58',marginLeft:6,fontSize:11}}>— Class {c}</span>}</span>
                }}
                renderSelected={i => {
                  const c = i.class||''
                  return <span><strong style={{color:CAT_COLOR[c]||'#e6edf3'}}>{i.icaoCode}</strong> {i.description}{c&&<span style={{marginLeft:6,fontSize:10,fontWeight:700,padding:'1px 5px',borderRadius:3,background:'rgba(0,0,0,0.3)',color:CAT_COLOR[c]}}>Class {c}</span>}</span>
                }} />
              {acClass && (
                <div style={{ fontSize:11, marginTop:4, color: compatible?'#22c55e':'#ef4444', display:'flex', alignItems:'center', gap:4 }}>
                  {compatible ? <><Check size={12}/> Compatible with this stand</> : <><AlertTriangle size={12}/> Class {acClass} — Stand accepts [{cats.join(',')}] only</>}
                </div>
              )}
            </div>

            {/* Category mismatch warning */}
            {catWarning && selAircraft && (
              <div style={{ background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)', borderRadius:6, padding:12, marginBottom:10 }}>
                <div style={{ fontSize:13, color:'#ef4444', fontWeight:600, marginBottom:8, display:'flex', alignItems:'center', gap:6 }}>
                  <AlertTriangle size={16}/> Class {acClass} — Stand accepts [{cats.join(',')}]. Force assign?
                </div>
                <div style={{display:'flex',gap:8}}>
                  <button onClick={()=>handleAssign(true)} style={{borderRadius:6,padding:'6px 14px',fontWeight:600,cursor:'pointer',background:'#f97316',color:'#fff',border:'none',fontSize:12}}>Force Assign (Violation)</button>
                  <button onClick={()=>setCatWarning(false)} style={{borderRadius:6,padding:'6px 14px',fontWeight:500,cursor:'pointer',background:'#484f58',color:'#e6edf3',border:'none',fontSize:12}}>Cancel</button>
                </div>
              </div>
            )}

            {/* Time conflict warning */}
            {conflicts.length > 0 && (
              <div style={{ marginBottom:10, background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.25)', borderRadius:6, padding:10 }}>
                <div style={{ fontSize:12, color:'#ef4444', fontWeight:600, display:'flex', alignItems:'center', gap:5, marginBottom:4 }}>
                  <AlertTriangle size={14}/> Time Conflict
                </div>
                {conflicts.map((c,i) => (
                  <div key={i} style={{ fontSize:11, color:'#f87171' }}>
                    Stand occupied {c.eta||c.arrival}–{addMin(c.etd||c.departure,15)} ({c.callsign||c.flightNo||'?'})
                  </div>
                ))}
              </div>
            )}

            {/* Time slot availability */}
            {arrTime && depTime && conflicts.length === 0 && (
              <div style={{ marginBottom:10, padding:'6px 10px', borderRadius:6, background:'rgba(34,197,94,0.1)', border:'1px solid rgba(34,197,94,0.2)', fontSize:12, color:'#22c55e', display:'flex', alignItems:'center', gap:5 }}>
                <Check size={14}/> Time slot available
              </div>
            )}

            {/* Stand recommendations (time-aware) */}
            {acClass && (recs.free.length > 0 || (recs.soonFree && recs.soonFree.length > 0)) && (
              <div style={{ marginBottom:10, background:'#161b22', borderRadius:6, padding:10, border:'1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:0.5, fontWeight:600, marginBottom:6 }}>
                  Compatible stands for Class {acClass}{arrTime && depTime ? ` (${arrTime}–${depTime})` : ''}
                </div>
                {recs.free.length > 0 && <div style={{marginBottom:4}}><span style={{fontSize:10,color:'#22c55e',fontWeight:600}}>Free: </span>
                  {recs.free.slice(0,12).map((s,i)=><button key={s.id} onClick={()=>onSelectStand(s)} style={{background:'none',border:'none',color:'#22c55e',cursor:'pointer',fontSize:11,fontWeight:600,padding:'1px 3px'}}>{s.id}{i<Math.min(recs.free.length,12)-1?', ':''}</button>)}
                </div>}
                {recs.soonFree && recs.soonFree.length > 0 && <div><span style={{fontSize:10,color:'#eab308',fontWeight:600}}>Soon free: </span>
                  {recs.soonFree.slice(0,8).map((r,i)=><button key={r.stand.id} onClick={()=>onSelectStand(r.stand)} style={{background:'none',border:'none',color:'#eab308',cursor:'pointer',fontSize:11,padding:'1px 3px'}}>{r.stand.id} ({r.freeAt}){i<Math.min(recs.soonFree.length,8)-1?', ':''}</button>)}
                </div>}
              </div>
            )}

            {/* Manual fields (shown after flight selected or manual mode) */}
            {(selFlight || manualFlight || !selAirline) && (<>
              {(manualFlight || !selAirline) && <div style={{marginBottom:10}}>
                <label style={lbl}>Flight Number</label>
                <input value={flightNo} onChange={e=>setFlightNo(e.target.value)} placeholder="e.g. TK376/7" style={inp}/>
              </div>}
              <div style={{marginBottom:10}}>
                <label style={lbl}>Route</label>
                <input value={route} onChange={e=>setRoute(e.target.value)} placeholder="e.g. IST-TBS-IST" style={inp}/>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
                <div><label style={lbl}>Arrival</label><input type="time" value={arrTime} onChange={e=>setArrTime(e.target.value)} style={inp}/></div>
                <div><label style={lbl}>Departure</label><input type="time" value={depTime} onChange={e=>setDepTime(e.target.value)} style={inp}/></div>
              </div>
              {gm !== null && <div style={{marginBottom:10,padding:'8px 10px',borderRadius:6,background:'#161b22',border:'1px solid rgba(255,255,255,0.06)',fontSize:12,color:'#7d8590'}}>
                Ground time: <strong style={{color:'#e6edf3'}}>{gm} min</strong>
                {freeAt && <> | Buffer: +15 min | Stand free at: <strong style={{color:'#38bdf8'}}>{freeAt}</strong></>}
              </div>}
            </>)}

            {/* Assignment type */}
            <div style={{marginBottom:14}}>
              <label style={lbl}>Assignment Type</label>
              <div style={{display:'flex',borderRadius:6,overflow:'hidden',border:'1px solid rgba(255,255,255,0.1)'}}>
                {['active','scheduled'].map(t=>(
                  <button key={t} onClick={()=>setAssignType(t)} style={{flex:1,padding:'8px 16px',fontWeight:500,cursor:'pointer',fontSize:12,border:'none',
                    background:assignType===t?'#388bfd':'#161b22',color:assignType===t?'#fff':'#7d8590'}}>{t==='active'?'Active (On Stand)':'Scheduled'}</button>
                ))}
              </div>
            </div>

            {(() => {
              const cfg = STANDS_CONFIG[stand.id]
              const { blocks, bothOccupied } = resolveBlocks(cfg, acClass)
              if (blocks.length === 0) return null
              return (
                <div style={{
                  padding: '8px 12px', borderRadius: 6, marginBottom: 10,
                  background: 'rgba(234,179,8,0.12)', border: '1px solid rgba(234,179,8,0.3)',
                  color: '#fef3c7', fontSize: 12, display: 'flex', alignItems: 'flex-start', gap: 8,
                }}>
                  <AlertTriangle size={14} color="#eab308" style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <b>This stand will {bothOccupied ? 'mark as occupied' : 'block'}:</b>{' '}
                    {blocks.join(', ')}
                    <div style={{ color: '#94a3b8', fontSize: 11, marginTop: 2 }}>
                      Linked stand{blocks.length !== 1 ? 's' : ''} auto-release when this assignment is removed.
                    </div>
                  </div>
                </div>
              )
            })()}

            <button onClick={()=>handleAssign(false)} style={{
              width: '100%', padding: '12px 16px', borderRadius: 10,
              fontWeight: 700, cursor: 'pointer', fontSize: 14, border: 'none',
              background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
              color: '#fff', letterSpacing: 0.3,
              boxShadow: '0 4px 12px rgba(16,185,129,0.3)',
            }}>
              Assign to Stand
            </button>
          </div>
        )}

        {/* ═══ OCCUPIED ═══ */}
        {stand.status === 'occupied' && f && (
          <div>
            <div style={hdr}>Current Assignment</div>
            <div style={{background:'#161b22',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:14,display:'flex',flexDirection:'column',gap:8}}>
              {f.airline && <div style={{display:'flex',alignItems:'center',gap:8}}><Plane size={14} color="#7d8590"/><span style={{fontSize:14,fontWeight:600,color:'#e6edf3'}}>{f.airlineCode||''} {f.callsign}</span></div>}
              {f.airline && <div style={{fontSize:12,color:'#7d8590'}}>{f.airline}</div>}
              {f.route && <div style={{fontSize:12,color:'#7d8590'}}>Route: {f.route}</div>}
              {f.aircraft && <div style={{fontSize:12,color:'#7d8590'}}>Aircraft: {f.aircraft} {f.aircraftName?`(${f.aircraftName})`:''} {f.aircraftCategory&&<span style={{marginLeft:4,fontSize:10,fontWeight:700,padding:'1px 5px',borderRadius:3,background:'rgba(0,0,0,0.3)',color:CAT_COLOR[f.aircraftCategory]||'#7d8590'}}>Class {f.aircraftCategory}</span>}</div>}
              {(f.eta||f.etd) && <div style={{display:'flex',gap:16,fontSize:12,color:'#7d8590',marginTop:4}}>{f.eta&&<span>Arr: <strong style={{color:'#e6edf3'}}>{f.eta}</strong></span>}{f.etd&&<span>Dep: <strong style={{color:'#e6edf3'}}>{f.etd}</strong></span>}</div>}
              {existGm!==null && <div style={{fontSize:12,color:'#7d8590'}}>Ground: <strong style={{color:'#e6edf3'}}>{existGm} min</strong> | Free at: <strong style={{color:'#38bdf8'}}>{existFreeAt}</strong></div>}
              {existGm!==null && <div style={{marginTop:6}}>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:10,color:'#484f58',marginBottom:3}}><span>Progress</span><span>{Math.round(pct)}%</span></div>
                <div style={{width:'100%',height:6,borderRadius:3,background:'#1c2128',overflow:'hidden'}}><div style={{width:`${pct}%`,height:'100%',borderRadius:3,background:pctCol,transition:'width 1s linear'}}/></div>
              </div>}
            </div>
            <div style={{display:'flex',flexDirection:'column',gap:8,marginTop:12}}>
              <button onClick={handleRemoveAll} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:600,cursor:'pointer',fontSize:13,border:'none',background:'#ef4444',color:'#fff'}}>Remove from Stand</button>
              <button onClick={()=>setToast({t:'info',m:'Select a compatible free stand on the map'})} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:600,cursor:'pointer',fontSize:13,border:'none',background:'#eab308',color:'#000'}}>Move to Another Stand</button>
            </div>
          </div>
        )}

        {/* ═══ VIOLATION ═══ */}
        {stand.status === 'violation' && f && (
          <div>
            <div style={hdr}>Violation</div>
            <div style={{background:'rgba(249,115,22,0.1)',border:'1px solid rgba(249,115,22,0.3)',borderRadius:8,padding:14,display:'flex',flexDirection:'column',gap:8}}>
              {f.callsign && <div style={{display:'flex',alignItems:'center',gap:8}}><Plane size={14} color="#f97316"/><span style={{fontSize:14,fontWeight:600,color:'#e6edf3'}}>{f.callsign}</span><span style={{fontSize:12,color:'#7d8590'}}>{f.aircraft}</span></div>}
              {f.airline && <div style={{fontSize:12,color:'#7d8590'}}>{f.airline}</div>}
              {f.note && <div style={{display:'flex',alignItems:'center',gap:6,fontSize:12,color:'#f97316'}}><AlertTriangle size={12}/>{f.note}</div>}
            </div>
            <button onClick={handleRemoveAll} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:600,cursor:'pointer',fontSize:13,border:'none',marginTop:12,background:'#ef4444',color:'#fff'}}>Remove from Stand</button>
          </div>
        )}

        {/* ═══ SCHEDULED ═══ */}
        {stand.status === 'scheduled' && f && f.callsign && (
          <div>
            <div style={hdr}>Scheduled Flight</div>
            <div style={{background:'#161b22',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:14,display:'flex',flexDirection:'column',gap:8}}>
              <div style={{display:'flex',alignItems:'center',gap:8}}><Calendar size={14} color="#eab308"/><span style={{fontSize:14,fontWeight:600,color:'#e6edf3'}}>{f.callsign}</span><span style={{fontSize:12,color:'#7d8590'}}>{f.aircraft}</span></div>
              {f.airline && <div style={{fontSize:12,color:'#7d8590'}}>{f.airline}</div>}
              {f.eta && <div style={{fontSize:12,color:'#7d8590'}}>ETA: {f.eta}</div>}
            </div>
            <button onClick={handleRemoveAll} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:600,cursor:'pointer',fontSize:13,border:'none',marginTop:12,background:'#ef4444',color:'#fff'}}>Cancel Scheduling</button>
          </div>
        )}

        {/* ═══ BLOCK ═══ */}
        <div style={{borderTop:'1px solid rgba(255,255,255,0.1)',paddingTop:16,marginTop:'auto'}}>
          <div style={hdr}>Stand Control</div>
          {stand.status === 'blocked' ? (
            <div>
              {f?.note && <div style={{background:'#161b22',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:12,marginBottom:10,display:'flex',alignItems:'center',gap:8}}><Ban size={14} color="#7d8590"/><span style={{fontSize:13,color:'#e6edf3'}}>{f.note}</span></div>}
              <button onClick={handleUnblock} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:600,cursor:'pointer',fontSize:13,border:'none',background:'#22c55e',color:'#fff'}}>Unblock Stand</button>
            </div>
          ) : (
            <div style={{position:'relative'}}>
              <button onClick={()=>setShowBlock(v=>!v)} style={{width:'100%',padding:'10px 16px',borderRadius:6,fontWeight:500,cursor:'pointer',fontSize:13,border:'none',background:'#484f58',color:'#e6edf3',display:'flex',alignItems:'center',justifyContent:'center',gap:8}}>
                <Lock size={14}/> Block Stand <ChevronDown size={14}/></button>
              {showBlock && <div style={{position:'absolute',bottom:'100%',left:0,right:0,background:'#161b22',border:'1px solid rgba(255,255,255,0.1)',borderRadius:6,marginBottom:4,boxShadow:'0 -8px 24px rgba(0,0,0,0.5)',zIndex:30}}>
                {BLOCK_REASONS.map((r,i)=><div key={r} onMouseDown={(e)=>{e.preventDefault();handleBlock(r)}} style={{padding:'10px 14px',cursor:'pointer',fontSize:13,color:'#e6edf3',borderBottom:i<BLOCK_REASONS.length-1?'1px solid rgba(255,255,255,0.05)':'none'}}
                  onMouseEnter={e=>e.currentTarget.style.background='#1c2128'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>{r}</div>)}
              </div>}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div style={{padding:'8px 16px',borderTop:'1px solid rgba(255,255,255,0.1)',fontSize:10,color:'#484f58'}}>
        Stand {stand.name} &middot; {stand.apron} &middot; [{cats.join(',')}]
      </div>

      {/* Toast */}
      {toast && <div style={{position:'absolute',top:60,left:12,right:12,zIndex:40,padding:'10px 14px',borderRadius:8,fontSize:13,fontWeight:500,color:'#fff',boxShadow:'0 4px 12px rgba(0,0,0,0.4)',
        background:toast.t==='error'?'rgba(239,68,68,0.95)':toast.t==='success'?'rgba(34,197,94,0.95)':'rgba(56,189,248,0.95)'}}>{toast.m}</div>}

      <style>{`
        @keyframes panelSlideIn{from{transform:translateX(100%);opacity:0}to{transform:translateX(0);opacity:1}}
        .tbs-panel-scroll{scrollbar-width:thin;scrollbar-color:rgba(99,102,241,0.5) rgba(255,255,255,0.05)}
        .tbs-panel-scroll::-webkit-scrollbar{width:4px}
        .tbs-panel-scroll::-webkit-scrollbar-track{background:rgba(255,255,255,0.05)}
        .tbs-panel-scroll::-webkit-scrollbar-thumb{background:rgba(99,102,241,0.5);border-radius:2px}
        .tbs-panel-scroll::-webkit-scrollbar-thumb:hover{background:rgba(99,102,241,0.8)}
        .tbs-assign-row{transition:background 0.15s}
        .tbs-assign-row:hover{background:rgba(255,255,255,0.04)}
        .tbs-assign-row:hover .tbs-del{opacity:1}
        .tbs-del{opacity:0;transition:opacity 0.15s}
        .tbs-inp:focus{border-color:#3b82f6 !important;box-shadow:0 0 0 3px rgba(59,130,246,0.15) !important}
        [data-panel="1"] input:focus,[data-panel="1"] textarea:focus{border-color:#3b82f6 !important;box-shadow:0 0 0 3px rgba(59,130,246,0.15) !important}
      `}</style>
    </div>,
    document.body
  )
}

// ═══════════════════════════════════════════════════════════
// TIMELINE TODAY — 24h bar + current-time indicator + assignment rows
// ═══════════════════════════════════════════════════════════
const TL_STATUS_COLOR = {
  occupied: 'rgba(239,68,68,0.85)',
  scheduled: 'rgba(234,179,8,0.85)',
  violation: 'rgba(249,115,22,0.85)',
  completed: 'rgba(100,116,139,0.6)',
}

function TimelineToday({ assignments, now, onRemove }) {
  const nMin = now.getHours() * 60 + now.getMinutes()
  const today = todayStr()
  const todayAsn = assignments.filter(a => !a.date || a.date === today)

  // Build segments from actual assignments (each assignment occupies arr→dep+15min)
  const segments = todayAsn.map(a => {
    const arr = timeToMin(a.eta || a.arrival)
    const dep = timeToMin(a.etd || a.departure)
    if (arr == null || dep == null) return null
    const free = dep + 15
    const isActive = nMin >= arr && nMin < free
    const isDone = a.status === 'completed' || nMin >= free
    const st = isDone ? 'completed'
      : a.isViolation ? 'violation'
      : isActive ? 'occupied' : 'scheduled'
    return { a, arr, free, status: st, isActive }
  }).filter(Boolean)

  return (
    <div>
      <div style={{
        fontSize: 10, color: '#64748b', textTransform: 'uppercase',
        letterSpacing: 1.2, fontWeight: 700, marginBottom: 10,
      }}>Timeline Today</div>

      {/* 24-hour bar */}
      <div style={{
        position: 'relative', height: 14, borderRadius: 4,
        background: 'rgba(255,255,255,0.05)',
        border: '1px solid rgba(255,255,255,0.06)',
        overflow: 'hidden', marginBottom: 4,
      }}>
        {segments.map((s, i) => (
          <div key={s.a.id || i} style={{
            position: 'absolute', top: 0, bottom: 0,
            left: `${(s.arr / 1440) * 100}%`,
            width: `${((s.free - s.arr) / 1440) * 100}%`,
            background: TL_STATUS_COLOR[s.status] || '#64748b',
            borderRight: '1px solid rgba(0,0,0,0.35)',
          }} />
        ))}
        {/* Current time indicator */}
        <div style={{
          position: 'absolute', top: -2, bottom: -2,
          left: `${(nMin / 1440) * 100}%`,
          width: 2, background: '#fff',
          boxShadow: '0 0 8px rgba(255,255,255,0.6)',
        }} />
        {/* Triangle pointer */}
        <div style={{
          position: 'absolute', top: -6,
          left: `calc(${(nMin / 1440) * 100}% - 4px)`,
          width: 0, height: 0, pointerEvents: 'none',
          borderLeft: '4px solid transparent',
          borderRight: '4px solid transparent',
          borderTop: '5px solid #fff',
        }} />
      </div>
      {/* Hour labels */}
      <div style={{
        display: 'flex', justifyContent: 'space-between', fontSize: 9,
        color: '#475569', fontFamily: 'monospace', marginBottom: 10,
      }}>
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </div>

      {/* Assignment rows */}
      <div>
        {segments.length === 0 && (
          <div style={{ fontSize: 11, color: '#64748b', padding: '6px 0' }}>No assignments today</div>
        )}
        {segments.map((s, i) => {
          const a = s.a
          const c = TL_STATUS_COLOR[s.status]
          const dot = s.status === 'completed' ? '#64748b' : c
          const span = s.free - s.arr
          const elapsed = s.status === 'completed' ? span : Math.max(0, Math.min(span, nMin - s.arr))
          const pct = span > 0 ? Math.round((elapsed / span) * 100) : 0
          return (
            <div key={a.id || i} className="tbs-assign-row" style={{
              padding: '6px 8px', borderRadius: 6, marginBottom: 2,
              display: 'flex', flexDirection: 'column', gap: 4,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                <span style={{
                  width: 8, height: 8, borderRadius: '50%',
                  background: dot, flexShrink: 0,
                }} />
                <span style={{ color: '#e6edf3', fontWeight: 600, fontFamily: 'monospace' }}>
                  {a.eta || a.arrival}–{addMin(a.etd || a.departure, 15)}
                </span>
                <span style={{ color: '#cbd5e1', flex: 1, minWidth: 0,
                               overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.callsign || a.flightNo || '—'}
                </span>
                <span style={{ color: '#64748b', fontSize: 11, fontFamily: 'monospace' }}>
                  {a.aircraft || a.aircraftType || ''}
                </span>
                <button className="tbs-del" onClick={() => onRemove(a.id)} title="Remove"
                  style={{
                    background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)',
                    color: '#f87171', cursor: 'pointer',
                    width: 20, height: 20, borderRadius: 4,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    flexShrink: 0, padding: 0,
                  }}><X size={11} /></button>
              </div>
              {/* progress bar */}
              <div style={{
                height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.06)',
                overflow: 'hidden', marginLeft: 16, marginRight: 26,
              }}>
                <div style={{
                  width: `${pct}%`, height: '100%',
                  background: pct >= 100 ? '#64748b' : c,
                  transition: 'width 1s linear',
                }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
