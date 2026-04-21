import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import {
  Maximize, Minimize, X, Clock,
  Wrench, Save, ZoomIn, Eye, Settings, Square,
  Grid3x3, AlignStartVertical, AlignEndVertical, AlignStartHorizontal,
  AlignEndHorizontal, AlignCenterVertical, AlignCenterHorizontal,
} from 'lucide-react'
import { stands as defaultStands } from '../data/stands'
import AssignmentPanel from '../components/AssignmentPanel'
import MapCanvas from '../components/MapCanvas'
import {
  onStandsSnapshot, updateStand as fsUpdateStand,
  batchUpdatePositions,
  refreshAllStandStatuses, appendHistoryEvent,
  addSimAssignment, removeSimAssignment, updateSimStand,
} from '../firebase/firestore'
import { computeStandStatus, slotToFlight, buildTimeline } from '../utils/timeSlots'
import { getImageRect } from '../utils/mapCoords'
import useMapControls from '../hooks/useMapControls'
import useMapZoom from '../hooks/useMapZoom'
import useSimulationMode from '../hooks/useSimulationMode'
import PasswordModal from '../components/PasswordModal'
import SimulationsPanel from '../components/SimulationsPanel'
import { ModeToggle, SimPickerButton, DayTabs, SimulationBanner } from '../components/SimModeControls'

const BAR_H = 44

const zoomBtnStyle = {
  width: 22, height: 22, borderRadius: 5,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.08)',
  color: '#94a3b8', cursor: 'pointer', fontSize: 14, fontWeight: 700,
  lineHeight: 1, padding: 0, flexShrink: 0,
}

const STATUS_COLOR = {
  free:'rgba(34,197,94,0.85)', occupied:'rgba(239,68,68,0.85)',
  scheduled:'rgba(234,179,8,0.85)', blocked:'rgba(107,114,128,0.85)',
  violation:'rgba(249,115,22,0.85)',
}
const STATUS_BORDER = {
  free:'rgba(34,197,94,0.6)', occupied:'rgba(239,68,68,0.6)',
  scheduled:'rgba(234,179,8,0.6)', blocked:'rgba(107,114,128,0.6)',
  violation:'rgba(249,115,22,0.6)',
}
const STATUS_LABEL = { free:'Free', occupied:'Occupied', scheduled:'Scheduled', blocked:'Blocked', violation:'Violation' }
const CAT_COLOR = { B:'#60a5fa', C:'#34d399', D:'#fbbf24', E:'#f87171', F:'#c084fc' }

function statusCounts(list) {
  const c = { free:0, occupied:0, scheduled:0, blocked:0, violation:0 }
  list.forEach(s => {
    // blocked_linked counts as Occupied (same physical presence), not Blocked
    const eff = s.status === 'blocked_linked' ? 'occupied' : s.status
    if (c[eff] !== undefined) c[eff]++
  })
  return c
}

// ═══════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════
export default function AerodromeMap() {
  // Stands — loaded from Firestore in real-time, fallback to local defaults
  const [stands, setStands] = useState(() => defaultStands.map(s => ({ ...s })))
  const [firestoreReady, setFirestoreReady] = useState(false)
  const [selected, setSelected] = useState(null)
  const [isFs, setIsFs] = useState(false)

  // Simulation mode — overlays sim day's assignments/status on live stand metadata
  const sm = useSimulationMode(stands)
  const [simPickerOpen, setSimPickerOpen] = useState(false)
  const effectiveStands = sm.effectiveStands

  // Clear panel when mode / sim / day changes (stale data)
  useEffect(() => { setSelected(null) }, [sm.mode, sm.simId, sm.dayKey])

  // Drag state — offset captured at mousedown; kept in a ref to avoid stale closures
  const dragStateRef = useRef({ isDragging: false, standId: null, offsetX: 0, offsetY: 0 })

  // Shared map controls (opacity, cardW, locked, editMode, showPwModal) via Firestore
  const {
    mapOpacity, cardW, locked, editMode, showPwModal,
    setLocked, setEditMode, setShowPwModal,
    handleOpacityChange, handleCardSizeChange,
    handleEditToggle, handleLockRequest, handlePwSubmit: mcHandlePwSubmit,
  } = useMapControls()

  // Per-session zoom & pan (wheel/pan disabled unless in edit mode)
  const {
    zoom, pan, boxZoom, isPanning, containerRef,
    zoomIn, zoomOut, reset: zoomReset,
    handleWheel, handleMouseDown,
  } = useMapZoom({ enabled: editMode })

  const [mobileSettings, setMobileSettings] = useState(false)

  // ── Firestore: real-time stands listener ──
  useEffect(() => {
    const unsub = onStandsSnapshot((fsStands) => {
      if (fsStands.length > 0) {
        setStands(fsStands)
        setFirestoreReady(true)
      }
    })
    return unsub
  }, [])

  // Snap & alignment
  const [snapGrid, setSnapGrid] = useState(false)
  const [multiSel, setMultiSel] = useState(new Set())  // multi-selected stand IDs
  const [guides, setGuides] = useState([])              // { axis:'h'|'v', pos:% }

  const canvasRef = useRef(null)
  const rootRef = useRef(null)

  const counts = statusCounts(effectiveStands)

  // ── Clock ──
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const time = now.toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', second:'2-digit' })

  // ── Auto-status refresh every 30s (updates stands based on time slots) ──
  useEffect(() => {
    const id = setInterval(() => { refreshAllStandStatuses().catch(() => {}) }, 30000)
    return () => clearInterval(id)
  }, [])

  // ── Snap helper: round % to nearest grid step ──
  const GRID_STEP_PCT = 0.5  // ~0.5% of container ≈ 10px on a 2000px-wide map
  const SNAP_THRESHOLD_PERCENT = 0.5  // spec: snap within 0.5% of image size

  const snapToGrid = useCallback((val) => {
    if (!snapGrid) return val
    return Math.round(val / GRID_STEP_PCT) * GRID_STEP_PCT
  }, [snapGrid])

  const checkSnapGuides = useCallback((xPercent, yPercent, draggedId) => {
    const out = { xPercent, yPercent, guides: [] }
    for (const other of stands) {
      if (other.id === draggedId) continue
      if (multiSel.has(other.id)) continue
      if (Math.abs(yPercent - other.y) < SNAP_THRESHOLD_PERCENT) {
        out.yPercent = other.y
        out.guides.push({ axis: 'h', pos: other.y })
      }
      if (Math.abs(xPercent - other.x) < SNAP_THRESHOLD_PERCENT) {
        out.xPercent = other.x
        out.guides.push({ axis: 'v', pos: other.x })
      }
    }
    return out
  }, [stands, multiSel])

  // ── Stand drag — capture offset at mousedown so stand lands EXACTLY where released ──
  const handleDragStart = useCallback((id, e) => {
    // Shift+mousedown toggles multi-select, does NOT initiate drag
    if (e.shiftKey) {
      setMultiSel(prev => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id); else next.add(id)
        return next
      })
      return
    }
    // Plain click: clear any existing selection, then drag just this one
    if (multiSel.size > 0) setMultiSel(new Set())

    const canvasEl = canvasRef.current
    const imgRect = getImageRect(canvasEl)
    const stand = stands.find(s => s.id === id)
    if (!imgRect || !stand) return

    // Stand's current on-screen center; offset is cursor - stand center
    const standScreenX = imgRect.left + (stand.x / 100) * imgRect.width
    const standScreenY = imgRect.top + (stand.y / 100) * imgRect.height
    dragStateRef.current = {
      isDragging: true,
      standId: id,
      offsetX: e.clientX - standScreenX,
      offsetY: e.clientY - standScreenY,
    }

    const onMove = (ev) => {
      const state = dragStateRef.current
      if (!state.isDragging) return
      const rect = getImageRect(canvasRef.current)
      if (!rect) return
      const newCenterX = ev.clientX - state.offsetX
      const newCenterY = ev.clientY - state.offsetY
      let xPct = ((newCenterX - rect.left) / rect.width) * 100
      let yPct = ((newCenterY - rect.top) / rect.height) * 100
      xPct = Math.max(0, Math.min(99, snapToGrid(xPct)))
      yPct = Math.max(0, Math.min(99, snapToGrid(yPct)))
      const snapped = checkSnapGuides(xPct, yPct, state.standId)
      setGuides(snapped.guides)
      // Optimistic local update — stand follows cursor in real time
      setStands(prev => prev.map(s => s.id === state.standId
        ? { ...s, x: snapped.xPercent, y: snapped.yPercent } : s))
    }

    const onUp = (ev) => {
      const state = dragStateRef.current
      if (state.isDragging) {
        const rect = getImageRect(canvasRef.current)
        if (rect) {
          const newCenterX = ev.clientX - state.offsetX
          const newCenterY = ev.clientY - state.offsetY
          let xPct = ((newCenterX - rect.left) / rect.width) * 100
          let yPct = ((newCenterY - rect.top) / rect.height) * 100
          xPct = Math.max(0, Math.min(99, snapToGrid(xPct)))
          yPct = Math.max(0, Math.min(99, snapToGrid(yPct)))
          const snapped = checkSnapGuides(xPct, yPct, state.standId)
          setStands(prev => prev.map(s => s.id === state.standId
            ? { ...s, x: snapped.xPercent, y: snapped.yPercent } : s))
          fsUpdateStand(state.standId, { x: snapped.xPercent, y: snapped.yPercent }).catch(() => {})
        }
      }
      dragStateRef.current = { isDragging: false, standId: null, offsetX: 0, offsetY: 0 }
      setGuides([])
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }, [stands, multiSel, snapToGrid, checkSnapGuides])

  // ── Stand click: non-edit opens panel; edit mode handled by drag-start ──
  const handleStandClick = useCallback((stand) => {
    if (!editMode) setSelected(stand)
  }, [editMode])

  // ── Alignment tools for multi-selected ──
  const alignStands = useCallback((mode) => {
    if (multiSel.size < 2) return
    const sel = stands.filter(s => multiSel.has(s.id))
    let updates = []

    if (mode === 'top')    { const v = Math.min(...sel.map(s=>s.y)); updates = sel.map(s=>({id:s.id, y:v})) }
    if (mode === 'bottom') { const v = Math.max(...sel.map(s=>s.y)); updates = sel.map(s=>({id:s.id, y:v})) }
    if (mode === 'left')   { const v = Math.min(...sel.map(s=>s.x)); updates = sel.map(s=>({id:s.id, x:v})) }
    if (mode === 'right')  { const v = Math.max(...sel.map(s=>s.x)); updates = sel.map(s=>({id:s.id, x:v})) }
    if (mode === 'centerH') { const avg = sel.reduce((a,s)=>a+s.y,0)/sel.length; updates = sel.map(s=>({id:s.id, y:avg})) }
    if (mode === 'centerV') { const avg = sel.reduce((a,s)=>a+s.x,0)/sel.length; updates = sel.map(s=>({id:s.id, x:avg})) }
    if (mode === 'distH') {
      // Spec: spacing = gap between first and second (sorted by X), applied incrementally
      const sorted = [...sel].sort((a,b) => a.x - b.x)
      const gap = sorted[1].x - sorted[0].x
      updates = sorted.map((s,i) => ({ id: s.id, x: sorted[0].x + gap * i }))
    }
    if (mode === 'distV') {
      const sorted = [...sel].sort((a,b) => a.y - b.y)
      const gap = sorted[1].y - sorted[0].y
      updates = sorted.map((s,i) => ({ id: s.id, y: sorted[0].y + gap * i }))
    }
    if (mode === 'autoRow') {
      const avgY = sel.reduce((a,s)=>a+s.y,0) / sel.length
      const sorted = [...sel].sort((a,b)=>a.x-b.x)
      const min = sorted[0].x, max = sorted[sorted.length-1].x
      const step = sel.length > 1 ? (max-min) / (sorted.length-1) : 0
      updates = sorted.map((s,i) => ({id:s.id, x: min + step*i, y: avgY}))
    }
    if (mode === 'autoCol') {
      const avgX = sel.reduce((a,s)=>a+s.x,0) / sel.length
      const sorted = [...sel].sort((a,b)=>a.y-b.y)
      const min = sorted[0].y, max = sorted[sorted.length-1].y
      const step = sel.length > 1 ? (max-min) / (sorted.length-1) : 0
      updates = sorted.map((s,i) => ({id:s.id, y: min + step*i, x: avgX}))
    }

    if (updates.length) {
      setStands(prev => {
        const map = {}; updates.forEach(u => { map[u.id] = u })
        return prev.map(s => map[s.id] ? { ...s, ...map[s.id] } : s)
      })
      updates.forEach(u => fsUpdateStand(u.id, u).catch(() => {}))
    }
  }, [multiSel, stands])

  // Clear multi-select when exiting edit mode
  useEffect(() => { if (!editMode) setMultiSel(new Set()) }, [editMode])

  // ── Edit/lock handler (delegates to hook with position-save on lock) ──
  const handlePwSubmit = useCallback(() => {
    mcHandlePwSubmit(() => {
      // Batch-save all stand positions when locking
      const positions = stands.map(s => ({ id: s.id, x: s.x, y: s.y }))
      return batchUpdatePositions(positions)
    })
  }, [mcHandlePwSubmit, stands])

  // ── Fullscreen ──
  const toggleFs = useCallback(() => {
    if (!document.fullscreenElement) rootRef.current?.requestFullscreen?.()
    else document.exitFullscreen?.()
  }, [])
  useEffect(() => {
    const h = () => setIsFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', h)
    return () => document.removeEventListener('fullscreenchange', h)
  }, [])

  const handleUpdateStand = useCallback((updatedStand, closePanel = false) => {
    if (sm.isSim) {
      // Sim mode: write to sim doc only; no live stands, no history events
      updateSimStand(sm.simId, sm.dayKey, updatedStand.id, {
        status: updatedStand.status,
        flight: updatedStand.flight || null,
        assignments: updatedStand.assignments || [],
      }).catch(err => console.error('Sim write failed:', err))
      if (closePanel) setSelected(null)
      else setSelected(updatedStand)
      return
    }
    // Live mode: optimistic local update + log history event
    setStands(prev => {
      const old = prev.find(s => s.id === updatedStand.id)
      if (old && old.status !== updatedStand.status) {
        const t = new Date().toISOString()
        const base = { time: t, standId: updatedStand.id }
        if (updatedStand.status === 'occupied' || updatedStand.status === 'scheduled') {
          appendHistoryEvent({ ...base, type: 'assign', flight: updatedStand.flight?.callsign || '', airline: updatedStand.flight?.airline || '', aircraft: updatedStand.flight?.aircraft || '', class: updatedStand.flight?.aircraftCategory || '' }).catch(()=>{})
        } else if (updatedStand.status === 'free' && (old.status === 'occupied' || old.status === 'violation')) {
          appendHistoryEvent({ ...base, type: 'remove', flight: old.flight?.callsign || '' }).catch(()=>{})
        } else if (updatedStand.status === 'blocked') {
          appendHistoryEvent({ ...base, type: 'block', reason: updatedStand.flight?.note || '' }).catch(()=>{})
        } else if (updatedStand.status === 'violation') {
          appendHistoryEvent({ ...base, type: 'violation', flight: updatedStand.flight?.callsign || '' }).catch(()=>{})
        }
      }
      return prev.map(s => s.id === updatedStand.id ? { ...s, ...updatedStand } : s)
    })
    // Write to Firestore — only send the fields that matter, not UI-only fields
    const fsData = {
      status: updatedStand.status,
      flight: updatedStand.flight || null,
    }
    fsUpdateStand(updatedStand.id, fsData).catch(err => console.error('Firestore write failed:', err))
    // Close panel or refresh selected stand
    if (closePanel) {
      setSelected(null)
    } else {
      setSelected(updatedStand)
    }
  }, [sm.isSim, sm.simId, sm.dayKey])

  // Keep the panel's `selected` in sync with sim snapshot updates
  useEffect(() => {
    if (!selected) return
    const fresh = effectiveStands.find(s => s.id === selected.id)
    if (!fresh) return
    const changed = fresh.status !== selected.status
      || (fresh.assignments?.length || 0) !== (selected.assignments?.length || 0)
    if (changed) setSelected(fresh)
  }, [effectiveStands, selected])

  // Sim-aware CRUD for AssignmentPanel
  const addAssignmentFn = sm.isSim
    ? (standId, slot) => addSimAssignment(sm.simId, sm.dayKey, standId, slot)
    : undefined
  const removeAssignmentFn = sm.isSim
    ? (standId, assignmentId) => removeSimAssignment(sm.simId, sm.dayKey, standId, assignmentId)
    : undefined

  // ═══════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════
  return (
    <>
      <div
        ref={rootRef}
        style={{
          position: 'fixed', top: 0, left: isFs ? 0 : 'var(--tbs-sb, 0px)', right: 0, bottom: 0,
          backgroundColor: '#0f172a', zIndex: isFs ? 50 : 2,
          display: 'flex', flexDirection: 'column',
          transition: 'left 0.2s ease-in-out',
        }}
      >
        {/* ═══ STATUS BAR ═══ */}
        <div style={{
          height: BAR_H, minHeight: BAR_H,
          background: sm.mode === 'simulation'
            ? 'linear-gradient(90deg, rgba(30,64,175,0.35), rgba(37,99,235,0.22))'
            : 'rgba(10,15,26,0.92)',
          borderBottom: sm.mode === 'simulation'
            ? '1px solid rgba(59,130,246,0.35)'
            : '1px solid rgba(255,255,255,0.08)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 12px', zIndex: 20, flexShrink: 0, fontSize: 12,
          color: '#94a3b8', userSelect: 'none', gap: 8,
        }}>
          {/* Left — clock & date */}
          <div style={{ display:'flex', alignItems:'center', gap:10, flexShrink:0 }}>
            <div style={{ display:'flex', alignItems:'center', gap:5 }}>
              <Clock size={13} color="#94a3b8" />
              <span style={{ fontFamily:'monospace', fontWeight:600, color:'#fff', fontSize:12 }}>{time}</span>
              <span style={{ color:'#475569', fontSize:10 }}>UTC+4</span>
            </div>
            <div className="hidden md:flex" style={{ alignItems:'center', gap:5, fontSize:11, color:'#cbd5e1' }}>
              <span style={{ color:'#475569' }}>|</span>
              <span>{now.toLocaleDateString('en-GB', { weekday:'short', day:'2-digit', month:'short', year:'numeric' })}</span>
            </div>
          </div>

          {/* Center — counts */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
            {Object.entries(counts).map(([s, n]) => (
              <div key={s} style={{ display:'flex', alignItems:'center', gap:4 }}>
                <span style={{ width:7, height:7, borderRadius:'50%', background:STATUS_COLOR[s], display:'inline-block' }} />
                <span className="hidden lg:inline" style={{ color:'#64748b', fontSize:11 }}>{STATUS_LABEL[s]}</span>
                <span style={{ fontWeight:600, color:STATUS_COLOR[s], fontSize:11 }}>{n}</span>
              </div>
            ))}
            <div style={{ paddingLeft:6, borderLeft:'1px solid rgba(255,255,255,0.1)', fontWeight:600, color:'#cbd5e1', fontSize:11 }}>
              {stands.length}
            </div>
          </div>

          {/* Right — controls + edit */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
            {/* Mode toggle + sim picker */}
            <ModeToggle mode={sm.mode} onChange={(m) => {
              sm.setMode(m)
              if (m === 'simulation' && !sm.simId) setSimPickerOpen(true)
            }} />
            {sm.mode === 'simulation' && (
              <SimPickerButton sim={sm.sim} onOpen={() => setSimPickerOpen(true)} />
            )}
            <div style={{ width:1, height:20, background:'rgba(255,255,255,0.08)' }} />
            {/* Desktop controls */}
            <div className="hidden md:flex" style={{ alignItems:'center', gap:10 }}>
              {/* Zoom buttons: − / % / + / ⟲ */}
              <div style={{ display:'flex', alignItems:'center', gap:3 }}>
                <button onClick={zoomOut} title="Zoom out" style={zoomBtnStyle}>−</button>
                <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:36, textAlign:'center',
                               fontFamily:'monospace' }}>
                  {Math.round(zoom * 100)}%
                </span>
                <button onClick={zoomIn} title="Zoom in" style={zoomBtnStyle}>+</button>
                <button onClick={zoomReset} title="Reset zoom (fit all)" style={{
                  ...zoomBtnStyle, fontSize: 13,
                }}>⟲</button>
              </div>
              {/* Opacity */}
              <div style={{ display:'flex', alignItems:'center', gap:5, opacity: locked && !editMode ? 0.4 : 1 }}>
                <Eye size={13} color="#64748b" />
                <input type="range" className="tbs-slider" min="10" max="100" step="5"
                  value={Math.round(mapOpacity * 100)}
                  onChange={e => handleOpacityChange(Number(e.target.value) / 100)}
                  disabled={locked && !editMode}
                  style={{ width:72 }} />
                <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:30, textAlign:'right' }}>
                  {Math.round(mapOpacity * 100)}%
                </span>
              </div>
              {/* Card Size */}
              <div style={{ display:'flex', alignItems:'center', gap:5, opacity: locked && !editMode ? 0.4 : 1 }}>
                <Square size={13} color="#64748b" />
                <input type="range" className="tbs-slider" min="30" max="80" step="2"
                  value={cardW}
                  onChange={e => handleCardSizeChange(Number(e.target.value))}
                  disabled={locked && !editMode}
                  style={{ width:72 }} />
                <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:30, textAlign:'right' }}>
                  {cardW}px
                </span>
              </div>
            </div>

            {/* Mobile settings toggle */}
            <div className="md:hidden" style={{ position:'relative' }}>
              <button onClick={() => setMobileSettings(v => !v)} style={{
                display:'flex', alignItems:'center', justifyContent:'center',
                width:32, height:32, borderRadius:6, background:'rgba(255,255,255,0.08)',
                border:'none', color:'#94a3b8', cursor:'pointer',
              }}><Settings size={15} /></button>
              {mobileSettings && (
                <div style={{
                  position:'absolute', top:36, right:0, zIndex:50,
                  background:'rgba(15,23,42,0.96)', backdropFilter:'blur(12px)',
                  border:'1px solid rgba(255,255,255,0.1)', borderRadius:10,
                  padding:12, width:200, boxShadow:'0 8px 24px rgba(0,0,0,0.4)',
                }}>
                  <div style={{ fontSize:10, color:'#475569', textTransform:'uppercase',
                                letterSpacing:1, fontWeight:600, marginBottom:8 }}>Map Controls</div>
                  <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:10 }}>
                    <ZoomIn size={13} color="#64748b" />
                    <span style={{ fontSize:11, color:'#94a3b8', minWidth:34 }}>Zoom</span>
                    <button onClick={zoomOut} style={zoomBtnStyle}>−</button>
                    <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:40, textAlign:'center', fontFamily:'monospace' }}>
                      {Math.round(zoom * 100)}%
                    </span>
                    <button onClick={zoomIn} style={zoomBtnStyle}>+</button>
                    <button onClick={zoomReset} style={{ ...zoomBtnStyle, fontSize:12 }}>⟲</button>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:10,
                                opacity: locked && !editMode ? 0.4 : 1 }}>
                    <Eye size={13} color="#64748b" />
                    <span style={{ fontSize:11, color:'#94a3b8', minWidth:34 }}>Alpha</span>
                    <input type="range" className="tbs-slider" min="10" max="100" step="5"
                      value={Math.round(mapOpacity * 100)}
                      onChange={e => handleOpacityChange(Number(e.target.value) / 100)}
                      disabled={locked && !editMode}
                      style={{ flex:1 }} />
                    <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:30 }}>
                      {Math.round(mapOpacity * 100)}%
                    </span>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:6,
                                opacity: locked && !editMode ? 0.4 : 1 }}>
                    <Square size={13} color="#64748b" />
                    <span style={{ fontSize:11, color:'#94a3b8', minWidth:34 }}>Card</span>
                    <input type="range" className="tbs-slider" min="30" max="80" step="2"
                      value={cardW}
                      onChange={e => handleCardSizeChange(Number(e.target.value))}
                      disabled={locked && !editMode}
                      style={{ flex:1 }} />
                    <span style={{ fontSize:10, color:'#94a3b8', fontWeight:600, minWidth:30 }}>
                      {cardW}px
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Divider */}
            <div style={{ width:1, height:20, background:'rgba(255,255,255,0.08)' }} />

            {/* Snap grid toggle (only in edit mode) */}
            {editMode && (
              <button onClick={() => setSnapGrid(v => !v)} title="Snap to Grid" style={{
                display:'flex', alignItems:'center', gap:4, padding:'4px 8px', borderRadius:6,
                background: snapGrid ? 'rgba(56,189,248,0.2)' : 'rgba(255,255,255,0.06)',
                border: snapGrid ? '1px solid rgba(56,189,248,0.4)' : '1px solid rgba(255,255,255,0.08)',
                color: snapGrid ? '#38bdf8' : '#64748b', cursor:'pointer', fontSize:10, fontWeight:600,
              }}><Grid3x3 size={12} /> Snap</button>
            )}

            {/* Edit/lock button */}
            {editMode ? (
              <button onClick={handleLockRequest} style={{
                display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6,
                background:'#059669', color:'#fff', border:'none', cursor:'pointer', fontSize:11, fontWeight:600,
              }}><Save size={12} /> Lock</button>
            ) : (
              <button onClick={handleEditToggle} style={{
                display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6,
                background:'rgba(255,255,255,0.08)', color:'#cbd5e1', border:'none', cursor:'pointer',
                fontSize:11, fontWeight:500,
              }}><Wrench size={12} /> Edit</button>
            )}
          </div>
        </div>

        {/* ═══ SIMULATION BANNER + DAY TABS (only when in sim mode) ═══ */}
        {sm.mode === 'simulation' && sm.sim && (
          <>
            <SimulationBanner sim={sm.sim} dayKey={sm.dayKey} />
            {sm.sim.dates?.length > 0 && (
              <div style={{
                flexShrink: 0, padding: '6px 12px',
                background: 'rgba(15,23,42,0.85)',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
                display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              }}>
                <span style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase',
                               letterSpacing: 0.5, fontWeight: 600 }}>Day</span>
                <DayTabs dates={sm.sim.dates} active={sm.dayKey} onChange={sm.selectDay} />
              </div>
            )}
          </>
        )}

        {/* ═══ MAP AREA — shared MapCanvas (pixel-identical with Visual Analytics) ═══ */}
        <MapCanvas
          stands={effectiveStands}
          zoom={zoom}
          pan={pan}
          boxZoom={boxZoom}
          isPanning={isPanning}
          mapOpacity={mapOpacity}
          cardW={cardW}
          readOnly={false}
          editMode={editMode}
          selectedStandId={selected?.id || null}
          multiSelIds={multiSel}
          onStandClick={handleStandClick}
          onStandDragStart={handleDragStart}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          containerRef={containerRef}
          canvasRef={canvasRef}
        >
          {/* Edit mode banner */}
          {editMode && (
            <div style={{
              position:'absolute', top:8, left:'50%', transform:'translateX(-50%)', zIndex:20,
              background:'rgba(2,132,199,0.92)', color:'#fff', fontSize:12, fontWeight:500,
              padding:'6px 16px', borderRadius:20, display:'flex', alignItems:'center', gap:8,
              backdropFilter:'blur(4px)', boxShadow:'0 4px 12px rgba(0,0,0,0.3)',
            }}>
              <span style={{ width:8, height:8, borderRadius:'50%', background:'#fff',
                             animation:'pulse 1.5s ease-in-out infinite' }} />
              Drag stands to reposition &middot; Click "Lock" when done
            </div>
          )}

          {/* Legend */}
          <div className="hidden sm:block" style={{
            position:'absolute', bottom:12, left:12, zIndex:20,
            background:'rgba(10,15,26,0.88)', backdropFilter:'blur(8px)',
            border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:'8px 12px',
          }}>
            {editMode && (
              <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:6, paddingBottom:6,
                            borderBottom:'1px solid rgba(255,255,255,0.08)' }}>
                <span style={{ width:6, height:6, borderRadius:'50%', background:'#38bdf8' }} />
                <span style={{ fontSize:10, color:'#38bdf8', fontWeight:500 }}>DRAG MODE</span>
              </div>
            )}
            <div style={{ display:'flex', gap:12 }}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <div key={k} style={{ display:'flex', alignItems:'center', gap:4 }}>
                  <span style={{ width:7, height:7, borderRadius:'50%', background:STATUS_COLOR[k], display:'inline-block' }} />
                  <span style={{ fontSize:10, color:'#64748b' }}>{v}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Fullscreen button */}
          <button onClick={toggleFs} title={isFs ? 'Exit fullscreen' : 'Fullscreen'}
            style={{
              position:'absolute', bottom:12, right:12, zIndex:20,
              width:40, height:40, borderRadius:8, border:'1px solid rgba(255,255,255,0.1)',
              background: isFs ? '#0284c7' : 'rgba(10,15,26,0.88)',
              color: isFs ? '#fff' : '#94a3b8',
              display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer',
              backdropFilter:'blur(8px)',
            }}>
            {isFs ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>

          {/* Alignment guide lines (shown while dragging) */}
          {guides.length > 0 && (
            <svg style={{ position:'absolute', inset:0, zIndex:18, pointerEvents:'none' }}>
              {guides.map((g, i) => g.axis === 'h' ? (
                <line key={i} x1="0" x2="100%" y1={`${g.pos}%`} y2={`${g.pos}%`}
                  stroke="#38bdf8" strokeWidth="1" strokeDasharray="6 4" opacity="0.7" />
              ) : (
                <line key={i} y1="0" y2="100%" x1={`${g.pos}%`} x2={`${g.pos}%`}
                  stroke="#38bdf8" strokeWidth="1" strokeDasharray="6 4" opacity="0.7" />
              ))}
            </svg>
          )}

          {/* Multi-select alignment toolbar — fixed top, high z-index */}
          {editMode && multiSel.size >= 2 && (
            <div style={{
              position:'fixed', top:60, left:'50%', transform:'translateX(-50%)', zIndex:9999,
              background:'rgba(15,25,50,0.97)', backdropFilter:'blur(10px)',
              border:'1px solid #3b82f6', borderRadius:8,
              padding:'6px 8px', display:'flex', alignItems:'center', gap:2,
              boxShadow:'0 8px 24px rgba(0,0,0,0.5), 0 0 0 1px rgba(59,130,246,0.2)',
            }}>
              <span style={{ fontSize:10, color:'#3b82f6', fontWeight:600, padding:'0 6px', whiteSpace:'nowrap' }}>
                {multiSel.size} selected
              </span>
              <div style={{ width:1, height:20, background:'rgba(255,255,255,0.1)', margin:'0 2px' }} />
              {[
                { mode:'left',    icon:<AlignStartVertical size={14}/>,   tip:'Align Left' },
                { mode:'centerV', icon:<AlignCenterVertical size={14}/>,  tip:'Align Center V' },
                { mode:'right',   icon:<AlignEndVertical size={14}/>,     tip:'Align Right' },
                { mode:'distH',   icon:<span style={{fontSize:11,fontWeight:700}}>⇔</span>, tip:'Distribute H' },
              ].map(b => (
                <button key={b.mode} onClick={() => alignStands(b.mode)} title={b.tip} style={{
                  width:28, height:28, borderRadius:5, display:'flex', alignItems:'center', justifyContent:'center',
                  background:'rgba(255,255,255,0.06)', border:'none', color:'#94a3b8', cursor:'pointer',
                }}>{b.icon}</button>
              ))}
              <div style={{ width:1, height:20, background:'rgba(255,255,255,0.1)', margin:'0 2px' }} />
              {[
                { mode:'top',     icon:<AlignStartHorizontal size={14}/>, tip:'Align Top' },
                { mode:'centerH', icon:<AlignCenterHorizontal size={14}/>,tip:'Align Center H' },
                { mode:'bottom',  icon:<AlignEndHorizontal size={14}/>,   tip:'Align Bottom' },
                { mode:'distV',   icon:<span style={{fontSize:11,fontWeight:700}}>⇕</span>, tip:'Distribute V' },
              ].map(b => (
                <button key={b.mode} onClick={() => alignStands(b.mode)} title={b.tip} style={{
                  width:28, height:28, borderRadius:5, display:'flex', alignItems:'center', justifyContent:'center',
                  background:'rgba(255,255,255,0.06)', border:'none', color:'#94a3b8', cursor:'pointer',
                }}>{b.icon}</button>
              ))}
              <div style={{ width:1, height:20, background:'rgba(255,255,255,0.1)', margin:'0 2px' }} />
              {/* Auto-arrange buttons */}
              <button onClick={() => alignStands('autoRow')} title="Auto-Row (horizontal line, equal spacing)"
                style={{ height:28, borderRadius:5, display:'flex', alignItems:'center', gap:3, padding:'0 8px',
                         background:'rgba(56,189,248,0.12)', border:'1px solid rgba(56,189,248,0.25)',
                         color:'#38bdf8', cursor:'pointer', fontSize:10, fontWeight:600, whiteSpace:'nowrap' }}>
                ═ Row
              </button>
              <button onClick={() => alignStands('autoCol')} title="Auto-Column (vertical line, equal spacing)"
                style={{ height:28, borderRadius:5, display:'flex', alignItems:'center', gap:3, padding:'0 8px',
                         background:'rgba(56,189,248,0.12)', border:'1px solid rgba(56,189,248,0.25)',
                         color:'#38bdf8', cursor:'pointer', fontSize:10, fontWeight:600, whiteSpace:'nowrap' }}>
                ‖ Col
              </button>
              <div style={{ width:1, height:20, background:'rgba(255,255,255,0.1)', margin:'0 2px' }} />
              <button onClick={() => setMultiSel(new Set())} title="Clear selection" style={{
                width:28, height:28, borderRadius:5, display:'flex', alignItems:'center', justifyContent:'center',
                background:'rgba(239,68,68,0.15)', border:'none', color:'#f87171', cursor:'pointer',
              }}><X size={13} /></button>
            </div>
          )}

          {/* Side panel */}
          {selected && !editMode && (
            <AssignmentPanel
              stand={selected}
              stands={effectiveStands}
              onClose={() => setSelected(null)}
              onUpdateStand={handleUpdateStand}
              onSelectStand={setSelected}
              now={now}
              addAssignmentFn={addAssignmentFn}
              removeAssignmentFn={removeAssignmentFn}
            />
          )}
        </MapCanvas>
      </div>

      {/* Password modal */}
      {showPwModal && (
        <PasswordModal mode={showPwModal} onSubmit={handlePwSubmit} onCancel={() => setShowPwModal(null)} />
      )}

      {/* Simulations picker */}
      <SimulationsPanel
        open={simPickerOpen}
        onClose={() => setSimPickerOpen(false)}
        selectedId={sm.simId}
        onSelect={(id) => {
          if (id == null) sm.clearSim()
          else sm.selectSim(id)
        }}
      />

    </>
  )
}

