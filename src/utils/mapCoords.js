// ═══════════════════════════════════════════════════════════
// Aspect-aware map coordinate conversion
// Stand positions are stored as percentages (0-100) of the
// IMAGE rect (not the container rect). This ensures stands
// appear at the same relative position on the image regardless
// of container size or aspect ratio (letterbox-safe).
// ═══════════════════════════════════════════════════════════

// Default apron-map.jpg aspect ratio; auto-detected on load and kept in sync.
export const DEFAULT_IMG_ASPECT = 2000 / 1415

/**
 * Compute the actual visible image rect inside a container with `object-fit: contain`.
 * Returns { left, top, width, height } in the container's coordinate space.
 */
export function computeImageBounds(containerW, containerH, imgAspect = DEFAULT_IMG_ASPECT) {
  if (!containerW || !containerH || containerW <= 0 || containerH <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 }
  }
  const cAspect = containerW / containerH
  if (cAspect > imgAspect) {
    // Container is wider than image → letterbox on left/right
    const h = containerH
    const w = h * imgAspect
    return { left: (containerW - w) / 2, top: 0, width: w, height: h }
  } else {
    // Container is taller than image → letterbox on top/bottom
    const w = containerW
    const h = w / imgAspect
    return { left: 0, top: (containerH - h) / 2, width: w, height: h }
  }
}

/**
 * Convert image-% coordinates (0-100) to pixel position within the container.
 */
export function imagePctToPx(xPct, yPct, containerW, containerH, imgAspect = DEFAULT_IMG_ASPECT) {
  const b = computeImageBounds(containerW, containerH, imgAspect)
  return {
    x: b.left + (xPct / 100) * b.width,
    y: b.top + (yPct / 100) * b.height,
  }
}

/**
 * Return the actual visible image rect on screen (viewport coordinates),
 * accounting for letterbox (object-fit: contain) and any CSS transform
 * on the canvas element (zoom + pan).
 */
export function getImageRect(canvasEl, imgAspect = DEFAULT_IMG_ASPECT) {
  if (!canvasEl) return null
  const r = canvasEl.getBoundingClientRect()
  const b = computeImageBounds(r.width, r.height, imgAspect)
  if (b.width <= 0 || b.height <= 0) return null
  return {
    left: r.left + b.left,
    top: r.top + b.top,
    width: b.width,
    height: b.height,
  }
}

/**
 * Convert a viewport pointer event (clientX, clientY) to image-% coordinates.
 * canvasEl should be the element whose bounding rect represents the map area
 * (post-transform — getBoundingClientRect returns the visual rect).
 */
export function pointerToImagePct(canvasEl, clientX, clientY, imgAspect = DEFAULT_IMG_ASPECT) {
  if (!canvasEl) return { xPct: 0, yPct: 0 }
  const r = canvasEl.getBoundingClientRect()
  const b = computeImageBounds(r.width, r.height, imgAspect)
  if (b.width === 0 || b.height === 0) return { xPct: 0, yPct: 0 }
  const xPct = ((clientX - r.left - b.left) / b.width) * 100
  const yPct = ((clientY - r.top - b.top) / b.height) * 100
  return {
    xPct: Math.max(0, Math.min(100, xPct)),
    yPct: Math.max(0, Math.min(100, yPct)),
  }
}
