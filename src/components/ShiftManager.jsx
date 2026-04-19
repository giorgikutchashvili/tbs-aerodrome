import { useState, useRef, useEffect, useCallback } from 'react'
import { X, Plus, Trash2, Clock, Users, History, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react'
import {
  onActiveShiftSnapshot, createShift, closeShift,
  logShiftEventFS, onShiftHistorySnapshot,
} from '../firebase/firestore'

// localStorage fallback for events (append-heavy, stays local then flushed on shift end)
function loadJson(key, fb) {
  try { const r = localStorage.getItem(key); return r != null ? JSON.parse(r) : fb } catch { return fb }
}
function saveJson(key, v) { localStorage.setItem(key, JSON.stringify(v)) }
const EVENTS_KEY = 'tbs-aerodrome-shift-events'

function detectShiftType(date) {
  const h = date.getHours()
  const m = date.getMinutes()
  const t = h * 60 + m
  return (t >= 540 && t < 1170) ? 'day' : 'night' // 09:00-19:30 = day
}

function fmtTime(dateStr) {
  if (!dateStr) return '--:--'
  const d = new Date(dateStr)
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function fmtDuration(ms) {
  if (!ms || ms < 0) return '0m'
  const totalMin = Math.floor(ms / 60000)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function fmtDate(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function timeInputValue(date) {
  const d = date || new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// ── Event logging (local + Firestore) ──────────────────────
let _activeShiftId = null
export function setActiveShiftId(id) { _activeShiftId = id }

export function logShiftEvent(type, detail) {
  // Local (fast, for end-of-shift summary)
  const events = loadJson(EVENTS_KEY, [])
  events.push({ type, detail, time: new Date().toISOString() })
  saveJson(EVENTS_KEY, events)
  // Firestore (async, for real-time sync)
  if (_activeShiftId) {
    logShiftEventFS(_activeShiftId, type, detail).catch(() => {})
  }
}

// ── Hook: useShift (Firestore-backed) ─────────────────────
export function useShift(stands) {
  const [activeShift, setActiveShift] = useState(null)
  const [shiftLoaded, setShiftLoaded] = useState(false)
  const [showStartModal, setShowStartModal] = useState(false)
  const [showEndModal, setShowEndModal] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  // Real-time listener for active shift — no auto-modal
  useEffect(() => {
    const unsub = onActiveShiftSnapshot((shift) => {
      setActiveShift(shift)
      setShiftLoaded(true)
    })
    return unsub
  }, [])

  const startShift = useCallback(async (data) => {
    await createShift({
      operators: data.operators,
      type: data.type,
      startTime: data.startTime,
      startStandSnapshot: stands.map(s => ({ id: s.id, status: s.status })),
    })
    saveJson(EVENTS_KEY, [])
    setShowStartModal(false)
  }, [stands])

  const endShift = useCallback(async (incomingOperators) => {
    if (!activeShift) return
    const events = loadJson(EVENTS_KEY, [])
    const summary = computeStats(activeShift, stands, events)

    // Close current shift in Firestore
    await closeShift(activeShift.id, { ...summary, events }, incomingOperators)

    // Create new shift for incoming operators
    await createShift({
      operators: incomingOperators,
      type: detectShiftType(new Date()),
      startTime: new Date().toISOString(),
      startStandSnapshot: stands.map(s => ({ id: s.id, status: s.status })),
    })
    saveJson(EVENTS_KEY, [])
    setShowEndModal(false)
  }, [activeShift, stands])

  return {
    activeShift, shiftLoaded,
    showStartModal, setShowStartModal,
    showEndModal, setShowEndModal,
    showHistory, setShowHistory,
    startShift, endShift,
  }
}

function computeStats(shift, stands, events) {
  const assigned = events.filter(e => e.type === 'assign').length
  const removed = events.filter(e => e.type === 'remove').length
  const violations = events.filter(e => e.type === 'violation').length
  const blocked = events.filter(e => e.type === 'block').length
  const standsUsed = new Set(events.filter(e => e.type === 'assign').map(e => e.detail?.standId)).size
  const currentOccupied = stands.filter(s => s.status === 'occupied').length
  const currentBlocked = stands.filter(s => s.status === 'blocked').length
  return { assigned, removed, violations, blocked, standsUsed, currentOccupied, currentBlocked }
}

// ── Shift Indicator (for status bar) ───────────────────────
export function ShiftIndicator({ shift, now, onEndShift, onHistory }) {
  if (!shift) return null
  const elapsed = now - new Date(shift.startTime)
  const icon = shift.type === 'day' ? '☀️' : '🌙'
  const label = shift.type === 'day' ? 'Day' : 'Night'
  const names = shift.operators.join(', ')

  return (
    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
      <div style={{ display:'flex', alignItems:'center', gap:5, padding:'2px 8px',
                    borderRadius:4, background:'rgba(255,255,255,0.05)', fontSize:11, color:'#94a3b8' }}>
        <span>{icon}</span>
        <span style={{ fontWeight:600, color:'#cbd5e1' }}>{label}</span>
        <span style={{ color:'#475569' }}>|</span>
        <Users size={11} color="#64748b" />
        <span style={{ maxWidth:120, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{names}</span>
        <span style={{ color:'#475569' }}>|</span>
        <span style={{ fontFamily:'monospace', color:'#38bdf8' }}>{fmtDuration(elapsed)}</span>
      </div>
      <button onClick={onHistory} title="Shift History"
        style={{ display:'flex', alignItems:'center', justifyContent:'center',
                 width:26, height:26, borderRadius:5, background:'rgba(255,255,255,0.06)',
                 border:'none', color:'#64748b', cursor:'pointer', fontSize:10 }}>
        <History size={12} />
      </button>
      <button onClick={onEndShift}
        style={{ padding:'3px 8px', borderRadius:5, background:'rgba(239,68,68,0.15)',
                 border:'1px solid rgba(239,68,68,0.3)', color:'#f87171', cursor:'pointer',
                 fontSize:10, fontWeight:600 }}>
        End Shift
      </button>
    </div>
  )
}

// ── Start Shift Modal ──────────────────────────────────────
export function StartShiftModal({ onStart, onCancel }) {
  const [operators, setOperators] = useState([''])
  const [shiftType, setShiftType] = useState(detectShiftType(new Date()))
  const [startTime, setStartTime] = useState(timeInputValue(new Date()))

  const addOperator = () => { if (operators.length < 4) setOperators([...operators, '']) }
  const removeOperator = (i) => { if (operators.length > 1) setOperators(operators.filter((_, idx) => idx !== i)) }
  const updateOperator = (i, v) => { const o = [...operators]; o[i] = v; setOperators(o) }

  const canStart = operators.some(o => o.trim().length > 0)

  const handleStart = () => {
    const names = operators.map(o => o.trim()).filter(Boolean)
    if (!names.length) return
    const [h, m] = startTime.split(':').map(Number)
    const start = new Date()
    start.setHours(h, m, 0, 0)
    onStart({ operators: names, type: shiftType, startTime: start.toISOString() })
  }

  return (
    <div style={{ position:'fixed', inset:0, zIndex:80, display:'flex', alignItems:'center',
                  justifyContent:'center', background:'rgba(0,0,0,0.7)', backdropFilter:'blur(4px)' }}>
      <div style={{ background:'#0d1117', border:'1px solid rgba(255,255,255,0.1)',
                    borderRadius:14, padding:28, width:400, maxWidth:'90vw',
                    boxShadow:'0 12px 48px rgba(0,0,0,0.6)' }}>
        {/* Header */}
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:20 }}>
          <div style={{ width:40, height:40, borderRadius:10, background:'rgba(34,197,94,0.15)',
                        display:'flex', alignItems:'center', justifyContent:'center' }}>
            <Clock size={20} color="#22c55e" />
          </div>
          <div>
            <div style={{ fontSize:16, fontWeight:700, color:'#e6edf3' }}>Start New Shift</div>
            <div style={{ fontSize:12, color:'#7d8590' }}>Enter operator details to begin</div>
          </div>
        </div>

        {/* Operators */}
        <div style={{ marginBottom:16 }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:8 }}>Operators</div>
          {operators.map((op, i) => (
            <div key={i} style={{ display:'flex', gap:8, marginBottom:6 }}>
              <input
                value={op}
                onChange={e => updateOperator(i, e.target.value)}
                placeholder={`Operator ${i + 1} name`}
                style={{ flex:1, padding:'8px 12px', borderRadius:6, background:'#161b22',
                         border:'1px solid rgba(255,255,255,0.1)', color:'#e6edf3', fontSize:13,
                         outline:'none' }}
              />
              {operators.length > 1 && (
                <button onClick={() => removeOperator(i)} style={{
                  width:36, borderRadius:6, background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.2)',
                  color:'#f87171', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
                }}><Trash2 size={14} /></button>
              )}
            </div>
          ))}
          {operators.length < 4 && (
            <button onClick={addOperator} style={{
              display:'flex', alignItems:'center', gap:5, padding:'6px 12px', borderRadius:6,
              background:'rgba(255,255,255,0.05)', border:'1px dashed rgba(255,255,255,0.1)',
              color:'#7d8590', cursor:'pointer', fontSize:12, width:'100%', justifyContent:'center',
            }}><Plus size={14} /> Add Operator</button>
          )}
        </div>

        {/* Shift type */}
        <div style={{ marginBottom:16 }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:8 }}>Shift Type</div>
          <div style={{ display:'flex', gap:8 }}>
            {['day', 'night'].map(t => (
              <button key={t} onClick={() => setShiftType(t)} style={{
                flex:1, padding:'8px 12px', borderRadius:6, cursor:'pointer', fontSize:13, fontWeight:500,
                background: shiftType === t ? (t === 'day' ? 'rgba(234,179,8,0.15)' : 'rgba(99,102,241,0.15)') : '#161b22',
                border: `1px solid ${shiftType === t ? (t === 'day' ? 'rgba(234,179,8,0.3)' : 'rgba(99,102,241,0.3)') : 'rgba(255,255,255,0.1)'}`,
                color: shiftType === t ? '#e6edf3' : '#7d8590',
              }}>{t === 'day' ? '☀️ Day (09:00–19:30)' : '🌙 Night (19:30–09:00)'}</button>
            ))}
          </div>
        </div>

        {/* Start time */}
        <div style={{ marginBottom:24 }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:8 }}>Start Time</div>
          <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
            style={{ padding:'8px 12px', borderRadius:6, background:'#161b22',
                     border:'1px solid rgba(255,255,255,0.1)', color:'#e6edf3', fontSize:14,
                     outline:'none', fontFamily:'monospace' }} />
        </div>

        {/* Buttons */}
        <div style={{ display:'flex', gap:10 }}>
          {onCancel && (
            <button onClick={onCancel} style={{
              flex:1, padding:'10px 16px', borderRadius:8, background:'#161b22',
              border:'1px solid rgba(255,255,255,0.1)', color:'#7d8590', cursor:'pointer',
              fontSize:13, fontWeight:500,
            }}>Cancel</button>
          )}
          <button onClick={handleStart} disabled={!canStart} style={{
            flex:2, padding:'10px 16px', borderRadius:8,
            background: canStart ? '#22c55e' : '#1c2128', color: canStart ? '#fff' : '#484f58',
            border:'none', cursor: canStart ? 'pointer' : 'default',
            fontSize:14, fontWeight:600,
          }}>Start Shift</button>
        </div>
      </div>
    </div>
  )
}

// ── End Shift Modal ────────────────────────────────────────
export function EndShiftModal({ shift, stands, onConfirm, onCancel }) {
  const [incoming, setIncoming] = useState([''])
  const events = loadJson(EVENTS_KEY, [])
  const stats = computeStats(shift, stands, events)
  const duration = Date.now() - new Date(shift.startTime)

  const addOp = () => { if (incoming.length < 4) setIncoming([...incoming, '']) }
  const removeOp = (i) => { if (incoming.length > 1) setIncoming(incoming.filter((_, idx) => idx !== i)) }
  const updateOp = (i, v) => { const o = [...incoming]; o[i] = v; setIncoming(o) }

  const canConfirm = incoming.some(o => o.trim().length > 0)

  const handleConfirm = () => {
    const names = incoming.map(o => o.trim()).filter(Boolean)
    if (!names.length) return
    onConfirm(names)
  }

  return (
    <div style={{ position:'fixed', inset:0, zIndex:80, display:'flex', alignItems:'center',
                  justifyContent:'center', background:'rgba(0,0,0,0.7)', backdropFilter:'blur(4px)' }}>
      <div style={{ background:'#0d1117', border:'1px solid rgba(255,255,255,0.1)',
                    borderRadius:14, padding:28, width:460, maxWidth:'90vw', maxHeight:'85vh',
                    overflow:'auto', boxShadow:'0 12px 48px rgba(0,0,0,0.6)' }}>
        {/* Header */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:40, height:40, borderRadius:10, background:'rgba(239,68,68,0.15)',
                          display:'flex', alignItems:'center', justifyContent:'center' }}>
              <Clock size={20} color="#ef4444" />
            </div>
            <div>
              <div style={{ fontSize:16, fontWeight:700, color:'#e6edf3' }}>End Shift & Hand Over</div>
              <div style={{ fontSize:12, color:'#7d8590' }}>
                {shift.type === 'day' ? '☀️' : '🌙'} {shift.operators.join(', ')}
              </div>
            </div>
          </div>
          <button onClick={onCancel} style={{ padding:6, borderRadius:8, background:'transparent',
                                               border:'none', color:'#7d8590', cursor:'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {/* Shift summary */}
        <div style={{ marginBottom:20 }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:10 }}>Shift Summary</div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
            <SumCard label="Duration" value={fmtDuration(duration)} color="#38bdf8" />
            <SumCard label="Aircraft Handled" value={stats.assigned} color="#22c55e" />
            <SumCard label="Stands Used" value={stats.standsUsed} color="#a78bfa" />
            <SumCard label="Removed" value={stats.removed} color="#f87171" />
            <SumCard label="Violations" value={stats.violations} color="#fb923c" />
            <SumCard label="Blocks" value={stats.blocked} color="#64748b" />
          </div>
        </div>

        {/* Current state */}
        <div style={{ marginBottom:20, padding:12, borderRadius:8, background:'#161b22',
                      border:'1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:8 }}>Current State (carries over)</div>
          <div style={{ display:'flex', gap:16, fontSize:12 }}>
            <span style={{ color:'#ef4444' }}>Occupied: <b>{stats.currentOccupied}</b></span>
            <span style={{ color:'#64748b' }}>Blocked: <b>{stats.currentBlocked}</b></span>
            <span style={{ color:'#22c55e' }}>Free: <b>{stands.filter(s => s.status === 'free').length}</b></span>
          </div>
        </div>

        {/* Incoming operators */}
        <div style={{ marginBottom:20 }}>
          <div style={{ fontSize:10, color:'#7d8590', textTransform:'uppercase', letterSpacing:1,
                        fontWeight:600, marginBottom:8 }}>Incoming Shift Operators</div>
          {incoming.map((op, i) => (
            <div key={i} style={{ display:'flex', gap:8, marginBottom:6 }}>
              <input value={op} onChange={e => updateOp(i, e.target.value)}
                placeholder={`Incoming operator ${i + 1}`}
                style={{ flex:1, padding:'8px 12px', borderRadius:6, background:'#161b22',
                         border:'1px solid rgba(255,255,255,0.1)', color:'#e6edf3', fontSize:13,
                         outline:'none' }} />
              {incoming.length > 1 && (
                <button onClick={() => removeOp(i)} style={{
                  width:36, borderRadius:6, background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.2)',
                  color:'#f87171', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
                }}><Trash2 size={14} /></button>
              )}
            </div>
          ))}
          {incoming.length < 4 && (
            <button onClick={addOp} style={{
              display:'flex', alignItems:'center', gap:5, padding:'6px 12px', borderRadius:6,
              background:'rgba(255,255,255,0.05)', border:'1px dashed rgba(255,255,255,0.1)',
              color:'#7d8590', cursor:'pointer', fontSize:12, width:'100%', justifyContent:'center',
            }}><Plus size={14} /> Add Operator</button>
          )}
        </div>

        {/* Buttons */}
        <div style={{ display:'flex', gap:10 }}>
          <button onClick={onCancel} style={{
            flex:1, padding:'10px 16px', borderRadius:8, background:'#161b22',
            border:'1px solid rgba(255,255,255,0.1)', color:'#7d8590', cursor:'pointer',
            fontSize:13, fontWeight:500,
          }}>Cancel</button>
          <button onClick={handleConfirm} disabled={!canConfirm} style={{
            flex:2, padding:'10px 16px', borderRadius:8,
            background: canConfirm ? '#ef4444' : '#1c2128', color: canConfirm ? '#fff' : '#484f58',
            border:'none', cursor: canConfirm ? 'pointer' : 'default',
            fontSize:14, fontWeight:600,
          }}>Close Shift & Hand Over</button>
        </div>
      </div>
    </div>
  )
}

function SumCard({ label, value, color }) {
  return (
    <div style={{ padding:'10px 12px', borderRadius:8, background:'#161b22',
                  border:'1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ fontSize:10, color:'#484f58', textTransform:'uppercase', letterSpacing:0.5 }}>{label}</div>
      <div style={{ fontSize:18, fontWeight:700, marginTop:2, color }}>{value}</div>
    </div>
  )
}

// ── Shift History Modal ────────────────────────────────────
export function ShiftHistoryModal({ onClose }) {
  const [history, setHistory] = useState([])
  const [expanded, setExpanded] = useState(null)

  // Load from Firestore in real-time
  useEffect(() => {
    const unsub = onShiftHistorySnapshot(setHistory)
    return unsub
  }, [])

  return (
    <div style={{ position:'fixed', inset:0, zIndex:80, display:'flex', alignItems:'center',
                  justifyContent:'center', background:'rgba(0,0,0,0.7)', backdropFilter:'blur(4px)' }}>
      <div style={{ background:'#0d1117', border:'1px solid rgba(255,255,255,0.1)',
                    borderRadius:14, padding:28, width:560, maxWidth:'90vw', maxHeight:'85vh',
                    display:'flex', flexDirection:'column', boxShadow:'0 12px 48px rgba(0,0,0,0.6)' }}>
        {/* Header */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <History size={20} color="#a78bfa" />
            <span style={{ fontSize:16, fontWeight:700, color:'#e6edf3' }}>Shift History</span>
          </div>
          <button onClick={onClose} style={{ padding:6, borderRadius:8, background:'transparent',
                                             border:'none', color:'#7d8590', cursor:'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {/* List */}
        <div style={{ flex:1, overflowY:'auto' }}>
          {history.length === 0 && (
            <div style={{ textAlign:'center', padding:40, color:'#484f58', fontSize:13 }}>
              No shift history yet
            </div>
          )}
          {history.map((s, i) => {
            const isOpen = expanded === i
            const duration = new Date(s.endTime) - new Date(s.startTime)
            return (
              <div key={s.id} style={{ marginBottom:8, borderRadius:8, border:'1px solid rgba(255,255,255,0.06)',
                                        background:'#161b22', overflow:'hidden' }}>
                {/* Row */}
                <button onClick={() => setExpanded(isOpen ? null : i)} style={{
                  width:'100%', display:'flex', alignItems:'center', justifyContent:'space-between',
                  padding:'10px 14px', background:'transparent', border:'none', cursor:'pointer',
                  color:'#e6edf3', textAlign:'left',
                }}>
                  <div style={{ display:'flex', alignItems:'center', gap:10, fontSize:13 }}>
                    <span>{s.type === 'day' ? '☀️' : '🌙'}</span>
                    <span style={{ fontWeight:600 }}>{fmtDate(s.startTime)}</span>
                    <span style={{ color:'#7d8590', fontSize:11 }}>
                      {fmtTime(s.startTime)} – {fmtTime(s.endTime)}
                    </span>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:10, fontSize:11, color:'#7d8590' }}>
                    <span>{fmtDuration(duration)}</span>
                    <span style={{ color:'#22c55e' }}>✈ {s.stats?.assigned || 0}</span>
                    {(s.stats?.violations || 0) > 0 && (
                      <span style={{ color:'#fb923c' }}>⚠ {s.stats.violations}</span>
                    )}
                    {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </div>
                </button>

                {/* Expanded detail */}
                {isOpen && (
                  <div style={{ padding:'0 14px 14px', borderTop:'1px solid rgba(255,255,255,0.06)' }}>
                    <div style={{ display:'flex', gap:16, fontSize:12, color:'#7d8590', margin:'10px 0' }}>
                      <span><Users size={12} style={{ verticalAlign:'middle' }} /> {s.operators.join(', ')}</span>
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:6, marginBottom:10 }}>
                      <MiniStat label="Assigned" value={s.stats?.assigned || 0} />
                      <MiniStat label="Removed" value={s.stats?.removed || 0} />
                      <MiniStat label="Stands Used" value={s.stats?.standsUsed || 0} />
                      <MiniStat label="Violations" value={s.stats?.violations || 0} />
                      <MiniStat label="Blocks" value={s.stats?.blocked || 0} />
                      <MiniStat label="Duration" value={fmtDuration(duration)} />
                    </div>
                    {/* Event log */}
                    {s.events && s.events.length > 0 && (
                      <div style={{ maxHeight:150, overflowY:'auto', fontSize:11, color:'#7d8590' }}>
                        <div style={{ fontSize:10, color:'#484f58', textTransform:'uppercase', letterSpacing:1,
                                      fontWeight:600, marginBottom:4 }}>Event Log</div>
                        {s.events.slice(0, 30).map((ev, j) => (
                          <div key={j} style={{ padding:'3px 0', borderBottom:'1px solid rgba(255,255,255,0.03)',
                                                display:'flex', gap:8 }}>
                            <span style={{ fontFamily:'monospace', color:'#484f58', fontSize:10, minWidth:40 }}>
                              {fmtTime(ev.time)}
                            </span>
                            <span style={{ color: ev.type === 'violation' ? '#fb923c' : ev.type === 'assign' ? '#22c55e' :
                                                  ev.type === 'remove' ? '#f87171' : '#7d8590' }}>
                              {ev.type}
                            </span>
                            <span>{ev.detail?.standId && `Stand ${ev.detail.standId}`} {ev.detail?.flight || ''}</span>
                          </div>
                        ))}
                        {s.events.length > 30 && (
                          <div style={{ padding:4, color:'#484f58', fontStyle:'italic' }}>
                            ...and {s.events.length - 30} more events
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function MiniStat({ label, value }) {
  return (
    <div style={{ padding:'6px 8px', borderRadius:6, background:'#0d1117',
                  border:'1px solid rgba(255,255,255,0.04)' }}>
      <div style={{ fontSize:9, color:'#484f58', textTransform:'uppercase' }}>{label}</div>
      <div style={{ fontSize:13, fontWeight:600, color:'#e6edf3' }}>{value}</div>
    </div>
  )
}
