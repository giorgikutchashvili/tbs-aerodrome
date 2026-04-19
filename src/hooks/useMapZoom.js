import { useState, useRef, useCallback } from 'react'

const MIN_ZOOM = 1.0
const MAX_ZOOM = 4.0
const BTN_ZOOM_IN = 1.2
const BTN_ZOOM_OUT = 0.8
const WHEEL_ZOOM_IN = 1.1
const WHEEL_ZOOM_OUT = 0.9

/**
 * Per-session zoom & pan state for the map.
 * - Mouse wheel zooms toward cursor   (only when `enabled`)
 * - Click & drag pans                 (only when `enabled`)
 * - Shift + click-drag box-zoom       (only when `enabled`)
 * - +/−/reset buttons always work     (basic navigation is never locked)
 * - Values are NOT persisted (reset on page reload)
 */
export default function useMapZoom({ enabled = true } = {}) {
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [boxZoom, setBoxZoom] = useState(null) // { x1, y1, x2, y2 } in container coords
  const [isPanning, setIsPanning] = useState(false)

  const containerRef = useRef(null)
  // Refs mirror state so handlers always see the latest values
  const zoomRef = useRef(zoom)
  const panRef = useRef(pan)
  zoomRef.current = zoom
  panRef.current = pan

  const clamp = (z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

  // Clamp pan so the scaled canvas never leaves the container.
  // Scaled canvas = containerW*zoom × containerH*zoom (canvas div is 100% × 100%).
  const clampPan = useCallback((px, py, z) => {
    const el = containerRef.current
    if (!el) return { x: px, y: py }
    const r = el.getBoundingClientRect()
    const cw = r.width, ch = r.height
    const scaledW = cw * z
    const scaledH = ch * z
    const minX = Math.min(0, cw - scaledW)
    const minY = Math.min(0, ch - scaledH)
    return {
      x: Math.min(0, Math.max(minX, px)),
      y: Math.min(0, Math.max(minY, py)),
    }
  }, [])

  // Zoom toward a specific screen point (cx, cy) in container coords
  const zoomAt = useCallback((factor, cx, cy) => {
    const prevZoom = zoomRef.current
    const newZoom = clamp(prevZoom * factor)
    if (newZoom === prevZoom) return
    const prevPan = panRef.current
    const rawPan = {
      x: cx - (cx - prevPan.x) * (newZoom / prevZoom),
      y: cy - (cy - prevPan.y) * (newZoom / prevZoom),
    }
    const newPan = clampPan(rawPan.x, rawPan.y, newZoom)
    setZoom(newZoom)
    setPan(newPan)
  }, [clampPan])

  const zoomIn = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    zoomAt(BTN_ZOOM_IN, r.width / 2, r.height / 2)
  }, [zoomAt])

  const zoomOut = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    zoomAt(BTN_ZOOM_OUT, r.width / 2, r.height / 2)
  }, [zoomAt])

  const reset = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  // Mouse wheel — zoom toward cursor (gated by `enabled`)
  const handleWheel = useCallback((e) => {
    if (!enabledRef.current) return
    const el = containerRef.current
    if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    const cx = e.clientX - r.left
    const cy = e.clientY - r.top
    zoomAt(e.deltaY > 0 ? WHEEL_ZOOM_OUT : WHEEL_ZOOM_IN, cx, cy)
  }, [zoomAt])

  // Click & drag — pan or box zoom (shift). Gated by `enabled`.
  const handleMouseDown = useCallback((e) => {
    if (!enabledRef.current) return
    if (e.button !== 0) return
    // Skip when interacting with stand boxes, UI panels, buttons, or inputs
    if (e.target.closest('[data-standbox]')) return
    if (e.target.closest('[data-panel]')) return
    if (e.target.closest('button')) return
    if (e.target.closest('input')) return

    const el = containerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const startX = e.clientX - r.left
    const startY = e.clientY - r.top

    if (e.shiftKey) {
      // ── Box zoom ──
      setBoxZoom({ x1: startX, y1: startY, x2: startX, y2: startY })

      const onMove = (ev) => {
        const x = ev.clientX - r.left
        const y = ev.clientY - r.top
        setBoxZoom({ x1: startX, y1: startY, x2: x, y2: y })
      }
      const onUp = (ev) => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)

        const endX = ev.clientX - r.left
        const endY = ev.clientY - r.top
        setBoxZoom(null)

        const x1 = Math.min(startX, endX)
        const x2 = Math.max(startX, endX)
        const y1 = Math.min(startY, endY)
        const y2 = Math.max(startY, endY)
        const bw = x2 - x1, bh = y2 - y1
        if (bw < 15 || bh < 15) return // too small — ignore

        // Fit selection box into container, zooming in
        const prevZoom = zoomRef.current
        const prevPan = panRef.current
        const factor = Math.min(r.width / bw, r.height / bh)
        const newZoom = clamp(prevZoom * factor)
        if (newZoom === prevZoom) return
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2
        const contentCx = (cx - prevPan.x) / prevZoom
        const contentCy = (cy - prevPan.y) / prevZoom
        const clamped = clampPan(
          r.width / 2 - contentCx * newZoom,
          r.height / 2 - contentCy * newZoom,
          newZoom,
        )
        setZoom(newZoom)
        setPan(clamped)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    } else {
      // ── Pan ──
      setIsPanning(true)
      const startPan = { ...panRef.current }
      const startZoom = zoomRef.current
      const onMove = (ev) => {
        const dx = ev.clientX - e.clientX
        const dy = ev.clientY - e.clientY
        setPan(clampPan(startPan.x + dx, startPan.y + dy, startZoom))
      }
      const onUp = () => {
        setIsPanning(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    }
  }, [clampPan])

  return {
    zoom, pan, boxZoom, isPanning,
    containerRef,
    zoomIn, zoomOut, reset, zoomAt,
    handleWheel, handleMouseDown,
  }
}
