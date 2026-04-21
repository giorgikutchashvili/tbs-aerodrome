import { useState, useLayoutEffect } from 'react'
import { buildTimeline } from '../utils/timeSlots'
import { computeImageBounds, DEFAULT_IMG_ASPECT } from '../utils/mapCoords'

// Shared visual constants — identical on both Aerodrome Map + Visual Analytics
export const STATUS_COLOR = {
  free:'rgba(34,197,94,0.85)', occupied:'rgba(239,68,68,0.85)',
  scheduled:'rgba(234,179,8,0.85)', blocked:'rgba(107,114,128,0.85)',
  violation:'rgba(249,115,22,0.85)',
  blocked_linked:'rgba(239,68,68,0.85)', // visually = occupied; chain icon is the differentiator
}
export const STATUS_BORDER = {
  free:'rgba(34,197,94,0.6)', occupied:'rgba(239,68,68,0.6)',
  scheduled:'rgba(234,179,8,0.6)', blocked:'rgba(107,114,128,0.6)',
  violation:'rgba(249,115,22,0.6)',
  blocked_linked:'rgba(239,68,68,0.6)',
}
export const STATUS_LABEL = {
  free:'Free', occupied:'Occupied', scheduled:'Scheduled',
  blocked:'Blocked', violation:'Violation',
  blocked_linked:'Occupied (Linked)',
}
export const CAT_COLOR = {
  B:'#60a5fa', C:'#34d399', D:'#fbbf24', E:'#f87171', F:'#c084fc',
}

export default function MapCanvas({
  stands = [],
  zoom = 1,
  pan = { x: 0, y: 0 },
  boxZoom = null,
  isPanning = false,
  mapOpacity = 1,
  cardW = 42,
  readOnly = false,
  editMode = false,
  selectedStandId = null,
  multiSelIds = null,
  highlightedStandId = null,
  onStandClick,
  onStandHoverChange,
  onStandDragStart,
  onWheel,
  onMouseDown,
  containerRef,   // outer (for mouse events + resize observer)
  canvasRef,      // inner scaled canvas (for drag coordinate calculations)
  children,
}) {
  const cardH = Math.round(cardW * 1.2)
  const [imgLoaded, setImgLoaded] = useState(false)
  const [imgError, setImgError] = useState(false)
  const [imgAspect, setImgAspect] = useState(DEFAULT_IMG_ASPECT)
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 })

  // Track container size to compute image bounds (unscaled CSS pixels)
  useLayoutEffect(() => {
    if (!containerRef?.current) return
    const compute = () => {
      const r = containerRef.current.getBoundingClientRect()
      setContainerSize({ w: r.width, h: r.height })
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [containerRef])

  const bounds = computeImageBounds(containerSize.w, containerSize.h, imgAspect)

  // Cursor reflects current interaction mode
  // - Panning: grabbing
  // - Edit mode: grab (map is pannable; stands override to 'move' individually)
  // - Locked: default (map is static — wheel/pan are no-ops)
  const cursor = isPanning ? 'grabbing' : (editMode ? 'grab' : 'default')

  return (
    <div
      ref={containerRef}
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      style={{
        position: 'relative', flex: 1, overflow: 'hidden',
        cursor, background: '#ffffff', userSelect: 'none',
      }}
    >
      {/* Scaled + translated canvas (image + dark overlay + stands) */}
      <div
        ref={canvasRef}
        style={{
          position: 'absolute', top: 0, left: 0,
          width: '100%', height: '100%',
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
      >
        <img
          src="/map/apron-map.jpg"
          alt="TBS Apron Map"
          draggable={false}
          onLoad={e => {
            setImgLoaded(true)
            if (e.target.naturalWidth && e.target.naturalHeight) {
              setImgAspect(e.target.naturalWidth / e.target.naturalHeight)
            }
          }}
          onError={() => setImgError(true)}
          style={{
            position: 'absolute', top: 0, left: 0,
            width: '100%', height: '100%',
            objectFit: 'contain', display: 'block',
            pointerEvents: 'none',
          }}
        />
        <div style={{
          position: 'absolute', inset: 0,
          backgroundColor: `rgba(0,0,0,${1 - mapOpacity})`,
          pointerEvents: 'none', zIndex: 1,
        }} />
        {imgLoaded && bounds.width > 0 && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
            {stands.map(s => (
              <StandBox
                key={s.id}
                stand={s}
                bounds={bounds}
                zoom={zoom}
                boxW={cardW} boxH={cardH}
                isSelected={selectedStandId === s.id}
                isMultiSel={multiSelIds ? multiSelIds.has(s.id) : false}
                isHighlighted={highlightedStandId === s.id}
                readOnly={readOnly}
                editMode={editMode}
                onDragStart={onStandDragStart}
                onClick={onStandClick ? (e) => onStandClick(s, e) : undefined}
                onHoverChange={onStandHoverChange}
              />
            ))}
          </div>
        )}
      </div>

      {/* Error fallback */}
      {imgError && (
        <div style={{
          position: 'absolute', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#ef4444', fontSize: 14, background: '#0f172a',
        }}>
          Image failed to load at /map/apron-map.jpg
        </div>
      )}

      {/* Box-zoom selection overlay */}
      {boxZoom && (() => {
        const x = Math.min(boxZoom.x1, boxZoom.x2)
        const y = Math.min(boxZoom.y1, boxZoom.y2)
        const w = Math.abs(boxZoom.x2 - boxZoom.x1)
        const h = Math.abs(boxZoom.y2 - boxZoom.y1)
        return (
          <div style={{
            position: 'absolute', left: x, top: y, width: w, height: h,
            border: '1.5px dashed #38bdf8',
            background: 'rgba(56,189,248,0.12)',
            pointerEvents: 'none', zIndex: 15,
            boxShadow: '0 0 0 1px rgba(0,0,0,0.2), inset 0 0 0 1px rgba(255,255,255,0.1)',
          }} />
        )
      })()}

      {/* Extra overlays (guides, toolbars, side panel, etc.) rendered by parent */}
      {children}

      <style>{`
        @keyframes mcHighlightPulse {
          0%, 100% {
            box-shadow: 0 0 0 4px rgba(255,255,255,0.8), 0 0 20px rgba(99,102,241,0.8);
          }
          50% {
            box-shadow: 0 0 0 6px rgba(255,255,255,0.5), 0 0 32px rgba(99,102,241,1);
          }
        }
      `}</style>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
// STAND BOX — positioned at image-%; counter-scales to stay same visual size
// ═══════════════════════════════════════════════════════════
function StandBox({
  stand, bounds, zoom, boxW, boxH,
  isSelected, isMultiSel, isHighlighted,
  readOnly, editMode,
  onDragStart, onClick, onHoverChange,
}) {
  const col = STATUS_COLOR[stand.status]
  const bdr = isMultiSel ? '#3b82f6' : STATUS_BORDER[stand.status]
  const inv = 1 / zoom

  // Pixel position inside the (unscaled) canvas — image-relative
  const px = bounds.left + (stand.x / 100) * bounds.width
  const py = bounds.top + (stand.y / 100) * bounds.height

  const scale = boxW / 42
  // Size tiers:
  //   < 20  → micro: only stand number
  //   20–30 → minimal: stand number + PBB dot
  //   30+   → full (keeps existing sub-thresholds: 36=badge, 50=timeline, 64=status)
  const isMicro = boxW < 20
  const fontSize = Math.max(6, Math.round(11 * scale))
  const badgeFontSize = Math.round(9 * scale)
  const badgePad = Math.max(2, Math.round(4 * scale))
  const pbbSize = Math.max(6, Math.round(9 * scale))
  const showPBB = !isMicro && stand.hasPBB
  const showBadge = boxW >= 36
  const showStatus = boxW >= 64
  const showTimeline = boxW >= 50

  const handlePointerDown = (e) => {
    if (readOnly) return
    if (!editMode) return
    e.preventDefault(); e.stopPropagation()
    onDragStart && onDragStart(stand.id, e)
  }
  const handleClick = (e) => {
    e.stopPropagation()
    onClick && onClick(e)
  }

  const isLinkedBlocked = stand.status === 'blocked_linked'
  const linkedFrom = stand.blockedBy || stand.flight?.linkedFrom
  const tooltip = isLinkedBlocked && linkedFrom
    ? `Occupied — blocked by Stand ${linkedFrom} (auto-releases when ${linkedFrom} is free)`
    : undefined

  return (
    <div
      data-standbox="1"
      data-standid={stand.id}
      title={tooltip}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onMouseEnter={() => onHoverChange && onHoverChange(stand.id)}
      onMouseLeave={() => onHoverChange && onHoverChange(null)}
      style={{
        position: 'absolute',
        left: px,
        top: py,
        width: boxW,
        height: boxH,
        transform: `scale(${inv}) translate(-50%, -50%)`,
        transformOrigin: '0 0',
        background: col,
        border: `1.5px solid ${bdr}`,
        borderRadius: Math.round(4 * scale),
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: showBadge ? Math.round(2 * scale) : 0,
        opacity: 0.70,
        cursor: readOnly && !onClick ? 'default' : (editMode ? 'move' : 'pointer'),
        userSelect: 'none',
        zIndex: isHighlighted ? 20 : (isSelected || isMultiSel ? 15 : 5),
        boxShadow: isHighlighted
          ? '0 0 0 4px rgba(255,255,255,0.8), 0 0 20px rgba(99,102,241,0.8)'
          : isMultiSel
            ? '0 0 0 2px #3b82f6, 0 0 12px rgba(59,130,246,0.5)'
            : editMode
              ? '0 0 8px rgba(56,189,248,0.4), 0 0 3px rgba(56,189,248,0.6)'
              : isSelected
                ? '0 0 0 2px #fff, 0 0 12px rgba(255,255,255,0.2)'
                : 'none',
        animation: isHighlighted ? 'mcHighlightPulse 1s ease-in-out infinite' : undefined,
      }}
    >
      {showPBB && (
        <span style={{
          position: 'absolute',
          top: -Math.round(pbbSize * 0.45),
          right: -Math.round(pbbSize * 0.45),
          width: pbbSize, height: pbbSize, borderRadius: '50%',
          background: '#38bdf8', border: '1.5px solid #7dd3fc',
        }} />
      )}
      {isLinkedBlocked && !isMicro && (
        <span style={{
          position: 'absolute',
          top: -Math.round(pbbSize * 0.3),
          left: -Math.round(pbbSize * 0.3),
          fontSize: Math.max(9, Math.round(12 * scale)),
          lineHeight: 1,
          filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
        }}>🔗</span>
      )}
      <span style={{ fontSize, fontWeight: 700, color: '#fff', lineHeight: 1 }}>{stand.name}</span>
      {showBadge && (
        <span style={{
          fontSize: badgeFontSize, fontWeight: 700,
          padding: `0 ${badgePad}px`, borderRadius: 2,
          lineHeight: `${Math.round(13 * scale)}px`,
          background: 'rgba(0,0,0,0.3)',
          color: CAT_COLOR[stand.category],
        }}>{stand.category}</span>
      )}
      {showStatus && (
        <span style={{
          fontSize: Math.round(7 * scale), fontWeight: 600,
          color: 'rgba(255,255,255,0.7)',
          lineHeight: 1, marginTop: 1,
          textTransform: 'uppercase', letterSpacing: 0.3,
        }}>{STATUS_LABEL[stand.status]}</span>
      )}
      {showTimeline && stand.assignments && stand.assignments.length > 0 && (() => {
        const tl = buildTimeline(stand.assignments)
        const tlColors = {
          free: 'rgba(34,197,94,0.4)',
          occupied: 'rgba(239,68,68,0.7)',
          scheduled: 'rgba(234,179,8,0.6)',
          violation: 'rgba(249,115,22,0.7)',
        }
        return (
          <div style={{
            position: 'absolute', bottom: 0, left: 0, right: 0,
            height: Math.max(2, Math.round(3 * scale)),
            borderRadius: '0 0 3px 3px',
            overflow: 'hidden', display: 'flex',
          }}>
            {tl.map((seg, i) => (
              <div key={i} style={{
                width: `${seg.widthPct}%`, height: '100%',
                background: tlColors[seg.status] || 'transparent',
              }} />
            ))}
          </div>
        )
      })()}
    </div>
  )
}
