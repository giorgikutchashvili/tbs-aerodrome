import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import {
  Search, Plane, Activity, X, Calendar, Clock,
  Wrench, Save, Maximize, Minimize, ZoomIn, Eye, Square, Settings,
  AlignStartVertical, AlignEndVertical, AlignStartHorizontal, AlignEndHorizontal,
} from 'lucide-react'
import {
  onStandsSnapshot, updateStand as fsUpdateStand,
} from '../firebase/firestore'
import MapCanvas from '../components/MapCanvas'
import { getImageRect } from '../utils/mapCoords'
import useMapControls from '../hooks/useMapControls'
import useMapZoom from '../hooks/useMapZoom'
import useSimulationMode from '../hooks/useSimulationMode'
import PasswordModal from '../components/PasswordModal'
import SimulationsPanel from '../components/SimulationsPanel'
import SimControlBar from '../components/SimControlBar'
import SimHourlyChart from '../components/SimHourlyChart'
import { standsAtTime, hourlyOccupancy, hourlyOccupancyByCategory } from '../utils/simAnalytics'

const zoomBtnStyle = {
  width: 22, height: 22, borderRadius: 5,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.08)',
  color: '#94a3b8', cursor: 'pointer', fontSize: 14, fontWeight: 700,
  lineHeight: 1, padding: 0, flexShrink: 0,
}

const vaAlignBtn = {
  width: 28, height: 28, borderRadius: 5,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(255,255,255,0.06)', border: 'none',
  color: '#cbd5e1', cursor: 'pointer',
}

const STATUS_COLOR = {
  free: '#22c55e', occupied: '#ef4444', scheduled: '#eab308',
  blocked: '#6b7280', violation: '#f97316',
}
const STATUS_LABEL = {
  free: 'Free', occupied: 'Occupied', scheduled: 'Scheduled',
  blocked: 'Blocked', violation: 'Violation',
}
const STATUS_ORDER = { occupied: 0, violation: 1, scheduled: 2, free: 3, blocked: 4 }
const CAT_COLOR = { B: '#60a5fa', C: '#34d399', D: '#fbbf24', E: '#f97316', F: '#ef4444' }

// ── Helpers ────────────────────────────────────────────────
function addMin(t, m) {
  if (!t) return ''
  const [h, mm] = t.split(':').map(Number)
  if (isNaN(h)) return ''
  const tot = h * 60 + (mm || 0) + m
  return `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`
}

function groundPct(f, now) {
  if (!f?.eta || !f?.etd) return 0
  const p1 = f.eta.split(':').map(Number), p2 = f.etd.split(':').map(Number)
  if (p1.some(isNaN) || p2.some(isNaN)) return 0
  const a = p1[0] * 60 + p1[1]; let d = p2[0] * 60 + p2[1]; if (d <= a) d += 1440
  const tot = d - a; if (tot <= 0) return 0
  let el = now.getHours() * 60 + now.getMinutes() - a
  if (el < -720) el += 1440; if (el < 0) return 0
  return Math.min(100, Math.max(0, (el / tot) * 100))
}

function minBetween(a, b) {
  if (!a || !b) return 0
  const [ah, am] = a.split(':').map(Number)
  const [bh, bm] = b.split(':').map(Number)
  if ([ah, am, bh, bm].some(isNaN)) return 0
  let d = (bh * 60 + bm) - (ah * 60 + am)
  if (d < 0) d += 1440
  return d
}

function fmtDuration(min) {
  if (!min || min < 0) return '—'
  const h = Math.floor(min / 60), m = min % 60
  if (h === 0) return `${m} min`
  if (m === 0) return `${h} hour${h !== 1 ? 's' : ''}`
  return `${h} hour${h !== 1 ? 's' : ''} ${m} min`
}

function minUntilFree(f, now) {
  if (!f?.etd) return 0
  const [h, m] = f.etd.split(':').map(Number)
  if (isNaN(h)) return 0
  const freeMin = h * 60 + (m || 0) + 15
  const nMin = now.getHours() * 60 + now.getMinutes()
  let d = freeMin - nMin
  if (d < 0) d += 1440
  return d
}

function getNextUpcoming(stand, now) {
  const list = stand.assignments || []
  if (!list.length) return null
  const today = now.toISOString().slice(0, 10)
  const nMin = now.getHours() * 60 + now.getMinutes()
  const upcoming = list
    .filter(a => (!a.date || a.date === today) && a.status !== 'completed')
    .map(a => {
      const t = a.eta || a.arrival || ''
      const [h, m] = t.split(':').map(Number)
      return { ...a, startMin: isNaN(h) ? -1 : h * 60 + (m || 0) }
    })
    .filter(a => a.startMin > nMin)
    .sort((a, b) => a.startMin - b.startMin)
  return upcoming[0] || null
}

function getLongTermInfo(stand) {
  const f = stand.flight
  if (!f?.parkedFrom || !f?.parkedUntil) return null
  const from = new Date(f.parkedFrom), until = new Date(f.parkedUntil)
  if (isNaN(from) || isNaN(until)) return null
  const days = Math.round((until - from) / 86400000)
  if (days < 3) return null
  return { from, until, days }
}

function fmtShortDate(d) {
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''
}
function fmtShortDateTime(d) {
  return d ? (
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  ) : ''
}

// ═══════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════
export default function VisualAnalytics() {
  const [stands, setStands] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [now, setNow] = useState(new Date())
  const [hoverId, setHoverId] = useState(null)
  const [linePos, setLinePos] = useState(null)
  const [modalStand, setModalStand] = useState(null)
  const [isFs, setIsFs] = useState(false)
  const [mobileSettings, setMobileSettings] = useState(false)

  // Simulation mode
  const sm = useSimulationMode(stands)
  const [simPickerOpen, setSimPickerOpen] = useState(false)
  const [simMin, setSimMin] = useState(12 * 60) // default 12:00

  // Overlay sim-clock status on top of sim-day stand data
  const effectiveStands = useMemo(() => {
    if (!sm.isSim) return sm.effectiveStands
    return standsAtTime(sm.effectiveStands, simMin)
  }, [sm.isSim, sm.effectiveStands, simMin])

  // Hourly occupancy — computed from raw assignments (not status-at-time), so it's stable across slider movement
  const simHourly = useMemo(() => {
    if (!sm.isSim) return []
    return hourlyOccupancy(sm.effectiveStands)
  }, [sm.isSim, sm.effectiveStands])
  const simHourlyByCat = useMemo(() => {
    if (!sm.isSim) return []
    return hourlyOccupancyByCategory(sm.effectiveStands)
  }, [sm.isSim, sm.effectiveStands])

  // Close the stand modal when simulation context changes (stale data)
  useEffect(() => { setModalStand(null) }, [sm.mode, sm.simId, sm.dayKey])

  // Shared map controls (opacity, cardW, locked, editMode, showPwModal)
  const {
    mapOpacity, cardW, locked, editMode, showPwModal,
    setShowPwModal,
    handleOpacityChange, handleCardSizeChange,
    handleEditToggle, handleLockRequest, handlePwSubmit,
  } = useMapControls()

  // Per-session zoom & pan
  const {
    zoom, pan, boxZoom, isPanning, containerRef: mapContainerRef,
    zoomIn, zoomOut, reset: zoomReset,
    handleWheel, handleMouseDown: handleMapMouseDown,
  } = useMapZoom({ enabled: editMode })

  // Drag state (ref-based to avoid stale closures in window event handlers)
  const dragStateRef = useRef({ isDragging: false, standId: null, offsetX: 0, offsetY: 0 })

  // Multi-select + alignment guides
  const [multiSel, setMultiSel] = useState(new Set())
  const [guides, setGuides] = useState([])

  const containerRef = useRef(null)
  const rootRef = useRef(null)
  const mapRef = useRef(null)
  const cardRefs = useRef({})
  const listRef = useRef(null)

  // ── Firestore listeners ──
  useEffect(() => {
    const unsub = onStandsSnapshot(list => { if (list.length) setStands(list) })
    return unsub
  }, [])
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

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

  // ── Modal ESC ──
  useEffect(() => {
    if (!modalStand) return
    const onKey = e => { if (e.key === 'Escape') setModalStand(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [modalStand])

  // ── Live updated stand for modal (sim-aware) ──
  const liveModalStand = useMemo(() => {
    if (!modalStand) return null
    return effectiveStands.find(s => s.id === modalStand.id) || modalStand
  }, [modalStand, effectiveStands])

  // ── Counts ──
  const counts = useMemo(() => {
    const c = { free: 0, occupied: 0, scheduled: 0, blocked: 0, violation: 0 }
    effectiveStands.forEach(s => {
      const eff = s.status === 'blocked_linked' ? 'occupied' : s.status
      if (c[eff] !== undefined) c[eff]++
    })
    return c
  }, [effectiveStands])

  const catBreakdown = useMemo(() => {
    const totals = { B: 0, C: 0, D: 0, E: 0, F: 0 }
    const occ = { B: 0, C: 0, D: 0, E: 0, F: 0 }
    effectiveStands.forEach(s => {
      const cats = s.categories || [s.category || 'C']
      cats.forEach(c => { if (totals[c] != null) totals[c]++ })
      if (['occupied', 'violation', 'scheduled', 'blocked_linked'].includes(s.status)) {
        const ac = s.flight?.aircraftCategory || cats[0] || 'C'
        if (occ[ac] != null) occ[ac]++
      }
    })
    return ['B', 'C', 'D', 'E', 'F'].map(k => ({ k, occ: occ[k], total: totals[k] }))
  }, [effectiveStands])

  // ── Filter + sort cards ──
  const visibleStands = useMemo(() => {
    let list = [...effectiveStands]
    if (filter !== 'all') {
      if (filter === 'occupied') list = list.filter(s => s.status === 'occupied' || s.status === 'violation')
      else list = list.filter(s => s.status === filter)
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(s =>
        s.id.toLowerCase().includes(q) ||
        (s.flight?.airline || '').toLowerCase().includes(q) ||
        (s.flight?.airlineCode || '').toLowerCase().includes(q) ||
        (s.flight?.callsign || '').toLowerCase().includes(q)
      )
    }
    list.sort((a, b) => {
      const oa = STATUS_ORDER[a.status] ?? 9
      const ob = STATUS_ORDER[b.status] ?? 9
      if (oa !== ob) return oa - ob
      return a.id.localeCompare(b.id, undefined, { numeric: true })
    })
    return list
  }, [effectiveStands, filter, search])

  // ── Auto-scroll right panel when a map stand is hovered ──
  useEffect(() => {
    if (!hoverId) return
    const el = cardRefs.current[hoverId]
    if (el && listRef.current) {
      // Only scroll if element is out of view
      const elR = el.getBoundingClientRect()
      const lR = listRef.current.getBoundingClientRect()
      if (elR.top < lR.top || elR.bottom > lR.bottom) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    }
  }, [hoverId])

  // ── Connector line on hover — viewport-fixed SVG, coords from getBoundingClientRect ──
  useLayoutEffect(() => {
    if (!hoverId || modalStand || !mapRef.current) { setLinePos(null); return }
    const stand = effectiveStands.find(s => s.id === hoverId)
    if (!stand) { setLinePos(null); return }
    const compute = () => {
      const standEl = mapRef.current?.querySelector(`[data-standid="${hoverId}"]`)
      if (!standEl) { setLinePos(null); return }
      const cardEl = cardRefs.current[hoverId] || document.getElementById(`panel-card-${hoverId}`)
      if (!cardEl) { setLinePos(null); return }
      const standR = standEl.getBoundingClientRect()
      const cardR = cardEl.getBoundingClientRect()
      setLinePos({
        x1: cardR.right,
        y1: cardR.top + cardR.height / 2,
        x2: standR.left + standR.width / 2,
        y2: standR.top + standR.height / 2,
        color: STATUS_COLOR[stand.status] || '#94a3b8',
      })
    }
    compute()
    const ro = new ResizeObserver(compute)
    if (containerRef.current) ro.observe(containerRef.current)
    window.addEventListener('resize', compute)
    window.addEventListener('scroll', compute, true)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', compute)
      window.removeEventListener('scroll', compute, true)
    }
  }, [hoverId, effectiveStands, modalStand, cardW, zoom, pan])

  // ── Snap guides: blue lines when dragged stand aligns with any other ──
  const SNAP_THRESHOLD_PERCENT = 0.5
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

  // ── Stand drag — offset captured at mousedown; stand lands EXACTLY where released ──
  const handleStandDragStart = useCallback((id, e) => {
    // Shift+mousedown toggles multi-select and skips drag
    if (e.shiftKey) {
      setMultiSel(prev => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id); else next.add(id)
        return next
      })
      return
    }
    if (multiSel.size > 0) setMultiSel(new Set())

    const stand = stands.find(s => s.id === id)
    const imgRect = getImageRect(mapRef.current)
    if (!stand || !imgRect) return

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
      const rect = getImageRect(mapRef.current)
      if (!rect) return
      const newCenterX = ev.clientX - state.offsetX
      const newCenterY = ev.clientY - state.offsetY
      let xPct = Math.max(0, Math.min(99, ((newCenterX - rect.left) / rect.width) * 100))
      let yPct = Math.max(0, Math.min(99, ((newCenterY - rect.top) / rect.height) * 100))
      const snapped = checkSnapGuides(xPct, yPct, state.standId)
      setGuides(snapped.guides)
      setStands(prev => prev.map(s => s.id === state.standId
        ? { ...s, x: snapped.xPercent, y: snapped.yPercent } : s))
    }
    const onUp = (ev) => {
      const state = dragStateRef.current
      if (state.isDragging) {
        const rect = getImageRect(mapRef.current)
        if (rect) {
          const newCenterX = ev.clientX - state.offsetX
          const newCenterY = ev.clientY - state.offsetY
          let xPct = Math.max(0, Math.min(99, ((newCenterX - rect.left) / rect.width) * 100))
          let yPct = Math.max(0, Math.min(99, ((newCenterY - rect.top) / rect.height) * 100))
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
  }, [stands, multiSel, checkSnapGuides])

  // ── Map stand click → open modal (non-edit only; edit mode handled by drag-start) ──
  const handleMapStandClick = useCallback((stand) => {
    if (!editMode) setModalStand(stand)
  }, [editMode])

  // ── Alignment operations on multi-selected stands ──
  const alignStands = useCallback((mode) => {
    if (multiSel.size < 2) return
    const sel = stands.filter(s => multiSel.has(s.id))
    let updates = []
    if (mode === 'left')    { const v = Math.min(...sel.map(s=>s.x)); updates = sel.map(s=>({id:s.id, x:v})) }
    if (mode === 'right')   { const v = Math.max(...sel.map(s=>s.x)); updates = sel.map(s=>({id:s.id, x:v})) }
    if (mode === 'top')     { const v = Math.min(...sel.map(s=>s.y)); updates = sel.map(s=>({id:s.id, y:v})) }
    if (mode === 'bottom')  { const v = Math.max(...sel.map(s=>s.y)); updates = sel.map(s=>({id:s.id, y:v})) }
    if (mode === 'distH') {
      const sorted = [...sel].sort((a,b) => a.x - b.x)
      const gap = sorted[1].x - sorted[0].x
      updates = sorted.map((s,i) => ({ id: s.id, x: sorted[0].x + gap * i }))
    }
    if (mode === 'distV') {
      const sorted = [...sel].sort((a,b) => a.y - b.y)
      const gap = sorted[1].y - sorted[0].y
      updates = sorted.map((s,i) => ({ id: s.id, y: sorted[0].y + gap * i }))
    }
    if (updates.length) {
      setStands(prev => {
        const map = {}; updates.forEach(u => { map[u.id] = u })
        return prev.map(s => map[s.id] ? { ...s, ...map[s.id] } : s)
      })
      updates.forEach(u => fsUpdateStand(u.id, u).catch(() => {}))
    }
  }, [multiSel, stands])

  // Clear multi-select when leaving edit mode
  useEffect(() => { if (!editMode) setMultiSel(new Set()) }, [editMode])

  return (
    <div ref={(el) => { containerRef.current = el; rootRef.current = el }} style={{
      position: 'fixed', top: 0, left: isFs ? 0 : 'var(--tbs-sb, 0px)', right: 0, bottom: 0,
      backgroundColor: '#0a0f1a', zIndex: isFs ? 50 : 2,
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
      transition: 'left 0.2s ease-in-out',
    }}>

      {/* ── TOP STATS BAR ── */}
      <div style={{
        flexShrink: 0, padding: '8px 14px',
        background: sm.mode === 'simulation'
          ? 'linear-gradient(90deg, rgba(30,64,175,0.35), rgba(37,99,235,0.22))'
          : 'rgba(10,15,26,0.98)',
        borderBottom: sm.mode === 'simulation'
          ? '1px solid rgba(59,130,246,0.35)'
          : '1px solid rgba(255,255,255,0.08)',
        display: 'flex', alignItems: 'center', gap: 12,
        flexWrap: 'wrap', color: '#e2e8f0', fontSize: 11, minHeight: 40,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Activity size={14} color="#38bdf8" />
          <span style={{ fontWeight: 600, fontSize: 12 }}>Visual Analytics</span>
        </div>
        <div style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.1)' }} />
        <span>Total <b style={{ color: '#fff' }}>{stands.length}</b></span>
        {Object.entries(counts).map(([k, v]) => (
          <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{
              width: 7, height: 7, borderRadius: '50%', background: STATUS_COLOR[k],
              animation: k === 'occupied' && v > 0 ? 'vaPulse 2s ease-in-out infinite' : 'none',
            }} />
            <span style={{ color: '#94a3b8' }}>{STATUS_LABEL[k]}</span>
            <span style={{ color: STATUS_COLOR[k], fontWeight: 700 }}>{v}</span>
          </div>
        ))}
        <div style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.1)' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {catBreakdown.map(c => {
            const color = CAT_COLOR[c.k] || '#94a3b8'
            const pct = c.total > 0 ? (c.occ / c.total) * 100 : 0
            return (
              <div key={c.k} title={`Class ${c.k} — ${c.occ}/${c.total} occupied`} style={{
                display: 'flex', alignItems: 'center', gap: 4,
                padding: '2px 6px', borderRadius: 5,
                background: `${color}11`,
                border: `1px solid ${color}44`,
                minWidth: 58,
              }}>
                <span style={{ color, fontWeight: 700, fontSize: 11 }}>{c.k}</span>
                <span style={{ color: '#e6edf3', fontSize: 10, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                  {c.occ}/{c.total}
                </span>
                <div style={{
                  flex: 1, minWidth: 22, height: 3, borderRadius: 2,
                  background: 'rgba(255,255,255,0.08)', overflow: 'hidden',
                }}>
                  <div style={{
                    width: `${pct}%`, height: '100%',
                    background: color, transition: 'width 0.3s ease',
                  }} />
                </div>
              </div>
            )
          })}
        </div>

        {/* Right-side controls: sliders + edit/lock + fullscreen (sim moves to slim bar below) */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {/* Desktop sliders */}
          <div className="hidden md:flex" style={{ alignItems: 'center', gap: 10 }}>
            {/* Zoom buttons: − / % / + / ⟲ */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <button onClick={zoomOut} title="Zoom out" style={zoomBtnStyle}>−</button>
              <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 36, textAlign: 'center',
                             fontFamily: 'monospace' }}>
                {Math.round(zoom * 100)}%
              </span>
              <button onClick={zoomIn} title="Zoom in" style={zoomBtnStyle}>+</button>
              <button onClick={zoomReset} title="Reset zoom" style={{ ...zoomBtnStyle, fontSize: 13 }}>⟲</button>
            </div>
            {/* Opacity */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: locked && !editMode ? 0.4 : 1 }}>
              <Eye size={13} color="#64748b" />
              <input type="range" className="tbs-slider" min="10" max="100" step="5"
                value={Math.round(mapOpacity * 100)}
                onChange={e => handleOpacityChange(Number(e.target.value) / 100)}
                disabled={locked && !editMode}
                style={{ width: 60 }} />
              <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 28, textAlign: 'right' }}>
                {Math.round(mapOpacity * 100)}%
              </span>
            </div>
            {/* Card Size */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, opacity: locked && !editMode ? 0.4 : 1 }}>
              <Square size={13} color="#64748b" />
              <input type="range" className="tbs-slider" min="10" max="80" step="2"
                value={cardW}
                onChange={e => handleCardSizeChange(Number(e.target.value))}
                disabled={locked && !editMode}
                style={{ width: 60 }} />
              <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 28, textAlign: 'right' }}>
                {cardW}px
              </span>
            </div>
          </div>

          {/* Mobile settings dropdown */}
          <div className="md:hidden" style={{ position: 'relative' }}>
            <button onClick={() => setMobileSettings(v => !v)} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 30, height: 30, borderRadius: 6, background: 'rgba(255,255,255,0.08)',
              border: 'none', color: '#94a3b8', cursor: 'pointer',
            }}><Settings size={15} /></button>
            {mobileSettings && (
              <div style={{
                position: 'absolute', top: 36, right: 0, zIndex: 50,
                background: 'rgba(15,23,42,0.96)', backdropFilter: 'blur(12px)',
                border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10,
                padding: 12, width: 220, boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
              }}>
                <div style={{ fontSize: 10, color: '#475569', textTransform: 'uppercase',
                              letterSpacing: 1, fontWeight: 600, marginBottom: 8 }}>Map Controls</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                  <ZoomIn size={13} color="#64748b" />
                  <span style={{ fontSize: 11, color: '#94a3b8', minWidth: 34 }}>Zoom</span>
                  <button onClick={zoomOut} style={zoomBtnStyle}>−</button>
                  <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 40,
                                 textAlign: 'center', fontFamily: 'monospace' }}>
                    {Math.round(zoom * 100)}%
                  </span>
                  <button onClick={zoomIn} style={zoomBtnStyle}>+</button>
                  <button onClick={zoomReset} style={{ ...zoomBtnStyle, fontSize: 12 }}>⟲</button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10,
                              opacity: locked && !editMode ? 0.4 : 1 }}>
                  <Eye size={13} color="#64748b" />
                  <span style={{ fontSize: 11, color: '#94a3b8', minWidth: 34 }}>Alpha</span>
                  <input type="range" className="tbs-slider" min="10" max="100" step="5"
                    value={Math.round(mapOpacity * 100)}
                    onChange={e => handleOpacityChange(Number(e.target.value) / 100)}
                    disabled={locked && !editMode}
                    style={{ flex: 1 }} />
                  <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 30 }}>
                    {Math.round(mapOpacity * 100)}%
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6,
                              opacity: locked && !editMode ? 0.4 : 1 }}>
                  <Square size={13} color="#64748b" />
                  <span style={{ fontSize: 11, color: '#94a3b8', minWidth: 34 }}>Card</span>
                  <input type="range" className="tbs-slider" min="10" max="80" step="2"
                    value={cardW}
                    onChange={e => handleCardSizeChange(Number(e.target.value))}
                    disabled={locked && !editMode}
                    style={{ flex: 1 }} />
                  <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, minWidth: 30 }}>
                    {cardW}px
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Divider */}
          <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.08)' }} />

          {/* Edit / Lock */}
          {editMode ? (
            <button onClick={handleLockRequest} style={{
              display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 6,
              background: '#059669', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 600,
            }}><Save size={12} /> Lock</button>
          ) : (
            <button onClick={handleEditToggle} style={{
              display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 6,
              background: 'rgba(255,255,255,0.08)', color: '#cbd5e1', border: 'none', cursor: 'pointer',
              fontSize: 11, fontWeight: 500,
            }}><Wrench size={12} /> Edit</button>
          )}

          {/* Fullscreen */}
          <button onClick={toggleFs} title={isFs ? 'Exit fullscreen' : 'Fullscreen'} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 30, height: 30, borderRadius: 6, cursor: 'pointer',
            background: isFs ? '#0284c7' : 'rgba(255,255,255,0.08)',
            border: isFs ? '1px solid rgba(56,189,248,0.5)' : 'none',
            color: isFs ? '#fff' : '#94a3b8',
          }}>{isFs ? <Minimize size={14} /> : <Maximize size={14} />}</button>
        </div>
      </div>

      {/* ── Slim sim control bar (always present; switches to Live/Sim) ── */}
      <SimControlBar
        mode={sm.mode}
        onModeChange={(m) => {
          sm.setMode(m)
          if (m === 'simulation' && !sm.simId) setSimPickerOpen(true)
        }}
        sim={sm.sim}
        onOpenSimPicker={() => setSimPickerOpen(true)}
        dayKey={sm.dayKey}
        onSelectDay={sm.selectDay}
        simMin={simMin}
        onSimMinChange={setSimMin}
        hourly={simHourly}
        totalStands={sm.effectiveStands.length}
        peakStands={sm.effectiveStands}
      />

      {/* ── Hourly occupancy chart — sim mode only ── */}
      {sm.isSim && (
        <SimHourlyChart
          hourlyByCat={simHourlyByCat}
          totalStands={sm.effectiveStands.length}
          simMin={simMin}
          onJumpToMin={setSimMin}
        />
      )}

      {/* ── MAIN ROW ── */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* ═══ LEFT PANEL (280px — hidden in fullscreen) ═══ */}
        {!isFs && (
        <div style={{
          width: 280, flexShrink: 0,
          background: '#0d1117', borderRight: '1px solid rgba(255,255,255,0.08)',
          display: 'flex', flexDirection: 'column', minHeight: 0,
        }}>
          <div style={{ padding: 10, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ position: 'relative' }}>
              <Search size={13} style={{
                position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)',
                color: '#484f58', pointerEvents: 'none',
              }} />
              <input
                value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Search stand, airline, flight..."
                style={{
                  width: '100%', boxSizing: 'border-box',
                  background: '#161b22', border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 6, padding: '7px 10px 7px 30px',
                  color: '#e6edf3', fontSize: 12, outline: 'none',
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: 3, marginTop: 8, flexWrap: 'wrap' }}>
              {[
                ['all', 'All'], ['occupied', 'Occupied'], ['scheduled', 'Scheduled'],
                ['free', 'Free'], ['blocked', 'Blocked'],
              ].map(([k, lbl]) => (
                <button key={k} onClick={() => setFilter(k)} style={{
                  padding: '3px 9px', borderRadius: 11, fontSize: 10, fontWeight: 500, cursor: 'pointer',
                  border: filter === k
                    ? `1px solid ${STATUS_COLOR[k] || '#38bdf8'}80`
                    : '1px solid rgba(255,255,255,0.1)',
                  background: filter === k
                    ? `${STATUS_COLOR[k] || '#38bdf8'}20`
                    : 'rgba(255,255,255,0.03)',
                  color: filter === k
                    ? (STATUS_COLOR[k] || '#38bdf8')
                    : '#94a3b8',
                }}>{lbl}</button>
              ))}
            </div>
          </div>
          <div style={{
            padding: '6px 12px', fontSize: 10, color: '#64748b',
            borderBottom: '1px solid rgba(255,255,255,0.04)',
          }}>
            {visibleStands.length} stand{visibleStands.length !== 1 ? 's' : ''}
          </div>
          <div ref={listRef} className="va-scroll" style={{
            flex: 1, overflowY: 'auto', overflowX: 'hidden',
            padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6,
          }}>
            {visibleStands.length === 0 && (
              <div style={{ textAlign: 'center', padding: 24, color: '#484f58', fontSize: 11 }}>
                No stands match
              </div>
            )}
            {visibleStands.map((s, i) => (
              <StandCard
                key={s.id} stand={s} now={now} index={i}
                hovered={hoverId === s.id}
                refFn={el => { if (el) cardRefs.current[s.id] = el; else delete cardRefs.current[s.id] }}
                onHover={setHoverId}
                onClick={() => setModalStand(s)}
              />
            ))}
          </div>
        </div>
        )}

        {/* ═══ MAP AREA (flex:1 — fills remaining space to the right) ═══ */}
        <MapCanvas
          stands={effectiveStands}
          zoom={zoom}
          pan={pan}
          boxZoom={boxZoom}
          isPanning={isPanning}
          mapOpacity={mapOpacity}
          cardW={cardW}
          readOnly={!editMode}
          editMode={editMode}
          multiSelIds={multiSel}
          highlightedStandId={hoverId}
          onStandClick={handleMapStandClick}
          onStandHoverChange={setHoverId}
          onStandDragStart={handleStandDragStart}
          onWheel={handleWheel}
          onMouseDown={handleMapMouseDown}
          containerRef={mapContainerRef}
          canvasRef={mapRef}
        >
          {editMode && (
            <div style={{
              position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 25,
              background: 'rgba(2,132,199,0.92)', color: '#fff', fontSize: 12, fontWeight: 500,
              padding: '6px 16px', borderRadius: 20, display: 'flex', alignItems: 'center', gap: 8,
              backdropFilter: 'blur(4px)', boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%', background: '#fff',
                animation: 'vaPulse 1.5s ease-in-out infinite',
              }} />
              Drag stands to reposition · Shift+click to multi-select · Click "Lock" when done
            </div>
          )}

          {/* Snap guide lines (while dragging) */}
          {guides.length > 0 && (
            <svg style={{ position: 'absolute', inset: 0, zIndex: 18, pointerEvents: 'none' }}>
              {guides.map((g, i) => g.axis === 'h' ? (
                <line key={i} x1="0" x2="100%" y1={`${g.pos}%`} y2={`${g.pos}%`}
                  stroke="#3b82f6" strokeWidth="1" strokeDasharray="4 4" opacity="0.8" />
              ) : (
                <line key={i} y1="0" y2="100%" x1={`${g.pos}%`} x2={`${g.pos}%`}
                  stroke="#3b82f6" strokeWidth="1" strokeDasharray="4 4" opacity="0.8" />
              ))}
            </svg>
          )}
        </MapCanvas>
      </div>

      {/* ── SVG CONNECTOR LINE — viewport-fixed overlay ── */}
      {linePos && (
        <svg style={{
          position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
          pointerEvents: 'none', zIndex: 9999,
        }}>
          <defs>
            <filter id="vaLineGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <line
            x1={linePos.x1} y1={linePos.y1} x2={linePos.x2} y2={linePos.y2}
            stroke={linePos.color} strokeWidth="1.5" strokeDasharray="6 4"
            opacity="0.8" filter="url(#vaLineGlow)"
            style={{ animation: 'vaLineDash 1s linear infinite' }}
          />
          {/* Card end (panel side) */}
          <circle cx={linePos.x1} cy={linePos.y1} r="6"
            fill="none" stroke={linePos.color} strokeWidth="2"
            opacity="0.9" style={{ animation: 'vaDotPulse 1.2s ease-in-out infinite' }} />
          <circle cx={linePos.x1} cy={linePos.y1} r="3"
            fill={linePos.color} opacity="1" />
          {/* Stand end (map side) */}
          <circle cx={linePos.x2} cy={linePos.y2} r="6"
            fill="none" stroke={linePos.color} strokeWidth="2"
            opacity="0.9" style={{ animation: 'vaDotPulse 1.2s ease-in-out infinite' }} />
          <circle cx={linePos.x2} cy={linePos.y2} r="3"
            fill={linePos.color} opacity="1" />
        </svg>
      )}

      {/* ── DETAIL MODAL ── */}
      {liveModalStand && (
        <DetailModal stand={liveModalStand} now={now} onClose={() => setModalStand(null)} />
      )}

      {/* ── Password modal (unlock for edit) ── */}
      {showPwModal && (
        <PasswordModal mode={showPwModal} onSubmit={handlePwSubmit} onCancel={() => setShowPwModal(null)} />
      )}

      {/* ── Simulations picker modal ── */}
      <SimulationsPanel
        open={simPickerOpen}
        onClose={() => setSimPickerOpen(false)}
        selectedId={sm.simId}
        onSelect={(id) => {
          if (id == null) sm.clearSim()
          else sm.selectSim(id)
        }}
      />

      {/* ── Alignment toolbar (2+ selected in edit mode) ── */}
      {editMode && multiSel.size >= 2 && (
        <div style={{
          position: 'fixed', top: 60, left: '50%', transform: 'translateX(-50%)', zIndex: 9999,
          background: 'rgba(15,25,50,0.97)', backdropFilter: 'blur(10px)',
          border: '1px solid #3b82f6', borderRadius: 8,
          padding: '6px 8px', display: 'flex', alignItems: 'center', gap: 2,
          boxShadow: '0 8px 24px rgba(0,0,0,0.5), 0 0 0 1px rgba(59,130,246,0.2)',
        }}>
          <span style={{ fontSize: 10, color: '#3b82f6', fontWeight: 600, padding: '0 6px', whiteSpace: 'nowrap' }}>
            {multiSel.size} selected
          </span>
          <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.1)', margin: '0 2px' }} />
          <button onClick={() => alignStands('distH')} title="Distribute horizontally" style={vaAlignBtn}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>↔</span>
          </button>
          <button onClick={() => alignStands('distV')} title="Distribute vertically" style={vaAlignBtn}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>↕</span>
          </button>
          <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.1)', margin: '0 2px' }} />
          <button onClick={() => alignStands('left')} title="Align left" style={vaAlignBtn}>
            <AlignStartVertical size={14} />
          </button>
          <button onClick={() => alignStands('right')} title="Align right" style={vaAlignBtn}>
            <AlignEndVertical size={14} />
          </button>
          <button onClick={() => alignStands('top')} title="Align top" style={vaAlignBtn}>
            <AlignStartHorizontal size={14} />
          </button>
          <button onClick={() => alignStands('bottom')} title="Align bottom" style={vaAlignBtn}>
            <AlignEndHorizontal size={14} />
          </button>
          <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.1)', margin: '0 2px' }} />
          <button onClick={() => setMultiSel(new Set())} title="Deselect" style={{
            ...vaAlignBtn, background: 'rgba(239,68,68,0.15)', color: '#f87171',
          }}><X size={13} /></button>
        </div>
      )}

      {/* ── CSS ── */}
      <style>{`
        @keyframes vaPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
        @keyframes vaLineDash { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -10; } }
        @keyframes vaDotPulse { 0%, 100% { r: 5; opacity: 0.9; } 50% { r: 9; opacity: 0.4; } }
        @keyframes vaCardIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes vaModalBackdropIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes vaModalIn {
          from { opacity: 0; transform: scale(0.96) translateY(6px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        .va-scroll { scrollbar-width: thin; scrollbar-color: rgba(99,102,241,0.5) rgba(255,255,255,0.03); }
        .va-scroll::-webkit-scrollbar { width: 6px; }
        .va-scroll::-webkit-scrollbar-track { background: rgba(255,255,255,0.03); }
        .va-scroll::-webkit-scrollbar-thumb { background: rgba(99,102,241,0.4); border-radius: 3px; }
        .va-scroll::-webkit-scrollbar-thumb:hover { background: rgba(99,102,241,0.7); }
      `}</style>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
// STAND CARD (right panel)
// ═══════════════════════════════════════════════════════════
function StandCard({ stand, now, index, hovered, refFn, onHover, onClick }) {
  const col = STATUS_COLOR[stand.status] || '#94a3b8'
  const f = stand.flight
  const cats = stand.categories || [stand.category || 'C']
  const isOcc = stand.status === 'occupied' || stand.status === 'violation'
  const isFree = stand.status === 'free'
  const pct = isOcc ? groundPct(f, now) : 0
  const pctCol = pct < 70 ? '#22c55e' : pct < 90 ? '#eab308' : '#ef4444'
  const freeAt = f?.etd ? addMin(f.etd, 15) : ''
  const mainCat = f?.aircraftCategory || cats[0] || 'C'
  const nextUpcoming = isFree ? getNextUpcoming(stand, now) : null
  const longTerm = getLongTermInfo(stand)
  const statusEmoji = {
    occupied: '🔴', violation: '🔴', scheduled: '🟡', free: '🟢', blocked: '⚫',
  }[stand.status] || '⚪'

  return (
    <div
      ref={refFn}
      id={`panel-card-${stand.id}`}
      onMouseEnter={() => onHover(stand.id)}
      onMouseLeave={() => onHover(null)}
      onClick={onClick}
      style={{
        position: 'relative',
        background: hovered ? 'rgba(30,41,59,0.95)' : 'rgba(22,27,34,0.85)',
        borderRadius: 6,
        padding: '7px 10px 8px 12px',
        fontSize: 11, color: '#e6edf3',
        cursor: 'pointer',
        border: `1px solid ${hovered ? col + '80' : 'rgba(255,255,255,0.06)'}`,
        borderLeftWidth: 3, borderLeftColor: col,
        boxShadow: hovered
          ? `0 2px 12px rgba(0,0,0,0.5), 0 0 0 1px ${col}40`
          : '0 1px 2px rgba(0,0,0,0.25)',
        transition: 'background 0.15s, box-shadow 0.15s, border-color 0.15s',
        animation: `vaCardIn 0.3s ease-out ${Math.min(index * 18, 400)}ms both`,
      }}
    >
      {/* Row 1: ✈ Stand 117  •  🔴 C (+PBB) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <Plane size={11} color={col} style={{ flexShrink: 0 }} />
          <span style={{ fontWeight: 700, fontSize: 12, color: '#fff' }}>Stand {stand.name}</span>
          <span style={{ color: '#64748b', fontSize: 11 }}>•</span>
          <span style={{ fontSize: 12 }}>{statusEmoji}</span>
          <span style={{
            fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 3,
            background: `${CAT_COLOR[mainCat] || '#94a3b8'}20`,
            color: CAT_COLOR[mainCat] || '#94a3b8',
          }}>{cats.length > 1 ? cats.join('/') : mainCat}</span>
        </div>
        {stand.hasPBB && (
          <span style={{
            fontSize: 8, fontWeight: 700, padding: '1px 4px', borderRadius: 3,
            background: 'rgba(56,189,248,0.18)', color: '#38bdf8', flexShrink: 0,
          }}>PBB</span>
        )}
      </div>

      {/* Row 2+: content by status */}
      {longTerm ? (
        <>
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>Long-term parking</div>
          <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 1 }}>
            {fmtShortDate(longTerm.from)} → {fmtShortDate(longTerm.until)} · <b style={{ color: '#38bdf8' }}>{longTerm.days} days</b>
          </div>
        </>
      ) : isFree ? (
        nextUpcoming ? (
          <>
            <div style={{ fontSize: 10, color: '#cbd5e1' }}>Available now</div>
            <div style={{
              fontSize: 10, color: '#94a3b8', marginTop: 1,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              Next: <b style={{ color: '#eab308' }}>{nextUpcoming.callsign || nextUpcoming.flightNo || '?'}</b>
              {nextUpcoming.eta && <> at <b style={{ color: '#cbd5e1' }}>{nextUpcoming.eta}</b></>}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 10, color: '#94a3b8' }}>Available now</div>
        )
      ) : stand.status === 'blocked' ? (
        <div style={{
          fontSize: 10, color: '#94a3b8',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>Blocked · {f?.note || '—'}</div>
      ) : stand.status === 'scheduled' ? (
        <>
          <div style={{
            fontSize: 10, color: '#cbd5e1',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            Next: <b>{f?.callsign || '—'}</b>
            {f?.eta && <> at <b style={{ color: '#eab308' }}>{f.eta}</b></>}
          </div>
          {f?.airline && (
            <div style={{
              fontSize: 10, color: '#94a3b8', marginTop: 1,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{f.airline}</div>
          )}
        </>
      ) : f && f.callsign ? (
        <>
          <div style={{
            fontSize: 10, color: '#cbd5e1',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {f.airline && <span style={{ color: '#94a3b8' }}>{f.airline} · </span>}
            <b>{f.callsign}</b>
          </div>
          {f.eta && f.etd && (
            <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 1 }}>
              {f.eta} → {f.etd}
              {freeAt && <span style={{ color: '#38bdf8' }}> · Free {freeAt}</span>}
            </div>
          )}
          {isOcc && pct > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 5 }}>
              <div style={{
                flex: 1, height: 4, borderRadius: 2,
                background: 'rgba(255,255,255,0.06)', overflow: 'hidden',
              }}>
                <div style={{
                  width: `${pct}%`, height: '100%', background: pctCol,
                  transition: 'width 1s linear',
                }} />
              </div>
              <span style={{ fontSize: 9, color: pctCol, fontWeight: 700, whiteSpace: 'nowrap' }}>
                {Math.round(pct)}%
              </span>
            </div>
          )}
          {stand.status === 'violation' && (
            <div style={{ fontSize: 9, color: '#f97316', marginTop: 2, fontWeight: 600 }}>⚠ VIOLATION</div>
          )}
        </>
      ) : (
        <div style={{ fontSize: 10, color: '#94a3b8' }}>{STATUS_LABEL[stand.status]}</div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
// DETAIL MODAL — glass morphism
// ═══════════════════════════════════════════════════════════
function DetailModal({ stand, now, onClose }) {
  const col = STATUS_COLOR[stand.status] || '#94a3b8'
  const f = stand.flight || {}
  const cats = stand.categories || [stand.category || 'C']
  const isOcc = stand.status === 'occupied' || stand.status === 'violation'
  const isBlocked = stand.status === 'blocked'
  const pct = isOcc ? groundPct(f, now) : 0
  const pctCol = pct < 70 ? '#22c55e' : pct < 90 ? '#eab308' : '#ef4444'

  const onStandMin = f.eta ? (() => {
    const [h, m] = f.eta.split(':').map(Number)
    if (isNaN(h)) return 0
    const nMin = now.getHours() * 60 + now.getMinutes()
    const aMin = h * 60 + (m || 0)
    let d = nMin - aMin
    if (d < 0) d += 1440
    return d
  })() : 0
  const freeAt = f.etd ? addMin(f.etd, 15) : ''
  const mUntilFree = f.etd ? minUntilFree(f, now) : 0

  const today = now.toISOString().slice(0, 10)
  const nMin = now.getHours() * 60 + now.getMinutes()
  const upcoming = (stand.assignments || [])
    .filter(a => (!a.date || a.date === today) && a.status !== 'completed')
    .map(a => {
      const t = a.eta || a.arrival || ''
      const [h, m] = t.split(':').map(Number)
      return { ...a, startMin: isNaN(h) ? -1 : h * 60 + (m || 0) }
    })
    .filter(a => a.startMin > nMin)
    .sort((a, b) => a.startMin - b.startMin)

  const longTerm = getLongTermInfo(stand)
  const onBackdropClick = e => { if (e.target === e.currentTarget) onClose() }

  const statusText = {
    free: '✅ Available now',
    occupied: '🔴 Currently Occupied',
    scheduled: '🟡 Scheduled for Arrival',
    blocked: '⚫ Blocked',
    violation: '🔴 Violation — Occupied',
  }[stand.status] || stand.status

  return (
    <div
      onClick={onBackdropClick}
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20, animation: 'vaModalBackdropIn 0.2s ease-out',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', minWidth: 360, maxWidth: 480, maxHeight: '90vh',
          overflowY: 'auto',
          background: 'rgba(10,20,40,0.88)', backdropFilter: 'blur(24px)',
          border: '1px solid rgba(255,255,255,0.12)', borderRadius: 16,
          boxShadow: '0 25px 50px rgba(0,0,0,0.5)',
          color: '#e6edf3', padding: 0,
          animation: 'vaModalIn 0.22s ease-out',
        }}
        className="va-scroll"
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px 14px', borderBottom: '1px solid rgba(255,255,255,0.1)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Plane size={16} color={col} />
              <span style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>Stand {stand.name}</span>
              <span style={{ color: '#64748b' }}>•</span>
              <span style={{ color: '#94a3b8', fontSize: 13 }}>{stand.apron}</span>
              <span style={{ color: '#64748b' }}>•</span>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                background: `${CAT_COLOR[cats[0]] || '#94a3b8'}22`,
                color: CAT_COLOR[cats[0]] || '#94a3b8',
                border: `1px solid ${CAT_COLOR[cats[0]] || '#94a3b8'}40`,
              }}>Cat {cats.join('/')}</span>
              {stand.hasPBB && (
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                  background: 'rgba(56,189,248,0.15)', color: '#38bdf8',
                  border: '1px solid rgba(56,189,248,0.3)',
                }}>PBB</span>
              )}
            </div>
            <div style={{ marginTop: 8, fontSize: 13, fontWeight: 600, color: col }}>
              {statusText}
            </div>
          </div>
          <button onClick={onClose} style={{
            flexShrink: 0, padding: 6, borderRadius: 8,
            background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.1)',
            color: '#cbd5e1', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }} title="Close (Esc)">
            <X size={18} />
          </button>
        </div>

        {/* Flight / occupied details */}
        {f.callsign && (
          <>
            <Section title="Flight">
              <Row label="Airline" value={f.airline || '—'} />
              <Row label="Flight" value={f.callsign} />
              {f.route && <Row label="Route" value={f.route} />}
              <Row label="Aircraft" value={
                f.aircraft && f.aircraftName ? `${f.aircraft} — ${f.aircraftName}`
                : (f.aircraft || f.aircraftName || '—')
              } />
              {f.aircraftCategory && (
                <Row label="Class" value={
                  <span style={{ color: CAT_COLOR[f.aircraftCategory], fontWeight: 700 }}>
                    {f.aircraftCategory}
                  </span>
                } />
              )}
            </Section>

            {(f.eta || f.etd) && (
              <Section title="Timing">
                {f.eta && <Row label="Arrived" value={f.eta} />}
                {f.etd && <Row label="Departs" value={f.etd} />}
                {isOcc && onStandMin > 0 && (
                  <Row label="On stand" value={fmtDuration(onStandMin)} />
                )}
                {freeAt && (
                  <Row label="Stand free at" value={
                    <><b style={{ color: '#38bdf8' }}>{freeAt}</b></>
                  } />
                )}
                {isOcc && pct > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginBottom: 4 }}>
                      <span>Progress</span>
                      <span>{Math.round(pct)}% elapsed</span>
                    </div>
                    <div style={{ height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                      <div style={{
                        width: `${pct}%`, height: '100%', borderRadius: 4, background: pctCol,
                        transition: 'width 1s linear',
                      }} />
                    </div>
                  </div>
                )}
              </Section>
            )}

            {isOcc && mUntilFree > 0 && (
              <div style={{
                padding: '14px 24px',
                background: 'rgba(234,179,8,0.08)',
                borderTop: '1px solid rgba(234,179,8,0.2)',
                borderBottom: '1px solid rgba(234,179,8,0.2)',
                display: 'flex', alignItems: 'center', gap: 10,
              }}>
                <Clock size={16} color="#eab308" />
                <span style={{ fontSize: 12, color: '#fef3c7' }}>
                  Unavailable for <b style={{ color: '#eab308' }}>{fmtDuration(mUntilFree)}</b> more
                </span>
              </div>
            )}

            {stand.status === 'violation' && (
              <div style={{
                padding: '12px 24px', background: 'rgba(249,115,22,0.1)',
                borderTop: '1px solid rgba(249,115,22,0.25)',
                fontSize: 12, color: '#fb923c',
              }}>
                <b>⚠ Category Mismatch</b>
                {f.aircraftCategory && (
                  <> — Class {f.aircraftCategory} aircraft on Cat {cats.join('/')} stand</>
                )}
              </div>
            )}
          </>
        )}

        {/* Scheduled only (no callsign for the live one) */}
        {stand.status === 'scheduled' && f.callsign && !f.eta && (
          <Section title="Scheduled">
            <Row label="Flight" value={f.callsign} />
            {f.airline && <Row label="Airline" value={f.airline} />}
          </Section>
        )}

        {/* Blocked reason */}
        {isBlocked && f.note && (
          <Section title="Block Reason">
            <div style={{ fontSize: 13, color: '#cbd5e1' }}>🔒 {f.note}</div>
          </Section>
        )}

        {/* Free availability */}
        {stand.status === 'free' && (
          <Section title="Availability">
            <div style={{ fontSize: 13, color: '#cbd5e1', marginBottom: 6 }}>
              This stand is available now and accepts aircraft of class <b>{cats.join(', ')}</b>.
            </div>
            {upcoming.length === 0 && (
              <div style={{ fontSize: 12, color: '#94a3b8' }}>No upcoming flights scheduled today.</div>
            )}
          </Section>
        )}

        {/* Upcoming today */}
        {upcoming.length > 0 && (
          <Section title="Upcoming Today">
            {upcoming.map((a, i) => (
              <div key={a.id || i} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0',
                borderBottom: i < upcoming.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none',
              }}>
                <span style={{ fontSize: 13 }}>🟡</span>
                <span style={{ fontSize: 12, color: '#cbd5e1', fontFamily: 'monospace' }}>
                  {a.eta || a.arrival}–{addMin(a.etd || a.departure, 15)}
                </span>
                <span style={{ fontSize: 12, color: '#e6edf3', fontWeight: 600 }}>
                  {a.callsign || a.flightNo || '—'}
                </span>
                {a.airline && (
                  <span style={{
                    fontSize: 11, color: '#94a3b8', marginLeft: 'auto',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {a.airline}
                  </span>
                )}
              </div>
            ))}
          </Section>
        )}

        {/* Long-term */}
        {longTerm && (
          <Section title="Long-Term Parking">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Calendar size={14} color="#38bdf8" />
              <span style={{ fontSize: 12 }}>Parked: <b>{fmtShortDateTime(longTerm.from)}</b></span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Calendar size={14} color="#38bdf8" />
              <span style={{ fontSize: 12 }}>
                Until: <b>{fmtShortDateTime(longTerm.until)}</b>
                <span style={{ color: '#64748b' }}> ({longTerm.days} days)</span>
              </span>
            </div>
          </Section>
        )}

        <div style={{ padding: '14px 24px 20px', display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={{
            padding: '8px 24px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer',
            background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)',
            color: '#e6edf3',
          }}>Close</button>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div style={{ padding: '14px 24px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{
        fontSize: 10, color: '#64748b', textTransform: 'uppercase',
        letterSpacing: 1, fontWeight: 600, marginBottom: 8,
      }}>{title}</div>
      {children}
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '3px 0', fontSize: 13 }}>
      <span style={{ color: '#94a3b8', minWidth: 100, fontSize: 12 }}>{label}:</span>
      <span style={{ color: '#e6edf3', flex: 1 }}>{value}</span>
    </div>
  )
}

