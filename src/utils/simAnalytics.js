import { timeToMin } from './timeSlots'

export const TURNAROUND_MIN = 15

// Assignment "footprint" in minutes from midnight: [arrival, freeAt)
function assignmentWindow(a) {
  const arr = timeToMin(a.eta || a.arrival)
  const dep = timeToMin(a.etd || a.departure)
  if (arr == null || dep == null) return null
  return { arr, free: dep + TURNAROUND_MIN, isV: !!a.isViolation }
}

/** Status of a single stand at a specific minute-of-day. Blocked is always blocked. */
export function standStatusAt(stand, simMin) {
  if (stand.status === 'blocked') return 'blocked'
  const assignments = stand.assignments || []
  for (const a of assignments) {
    const w = assignmentWindow(a)
    if (!w) continue
    if (w.arr <= simMin && simMin < w.free) {
      return w.isV ? 'violation' : 'occupied'
    }
  }
  // Scheduled = next arrival within 60 min
  let soonest = Infinity
  for (const a of assignments) {
    const w = assignmentWindow(a)
    if (!w) continue
    if (w.arr > simMin && w.arr - simMin < soonest) soonest = w.arr - simMin
  }
  if (soonest <= 60) return 'scheduled'
  return 'free'
}

/**
 * Rewrite each stand's visible status to reflect the sim clock.
 * `flight` is swapped to the currently-active assignment (if any) for detail-panel rendering.
 */
export function standsAtTime(stands, simMin) {
  return stands.map(s => {
    const status = standStatusAt(s, simMin)
    if (status === 'blocked') return { ...s, status }
    const assignments = s.assignments || []
    let active = null
    for (const a of assignments) {
      const w = assignmentWindow(a)
      if (!w) continue
      if (w.arr <= simMin && simMin < w.free) { active = a; break }
    }
    // Pick next upcoming if scheduled
    if (!active && status === 'scheduled') {
      let best = null, bestDelta = Infinity
      for (const a of assignments) {
        const w = assignmentWindow(a); if (!w) continue
        if (w.arr > simMin && w.arr - simMin < bestDelta) { best = a; bestDelta = w.arr - simMin }
      }
      active = best
    }
    const flight = active ? {
      airline: active.airline || '',
      callsign: active.callsign || '',
      aircraft: active.aircraft || '',
      aircraftCategory: active.aircraftCategory || '',
      route: active.route || '',
      eta: active.eta || active.arrival || '',
      etd: active.etd || active.departure || '',
    } : null
    return { ...s, status, flight }
  })
}

/**
 * Per-hour occupancy broken down by aircraft category.
 * Returns an array of 24 entries: { hour, B, C, D, E, F, total }.
 * A stand is counted once per hour under the *aircraft's* class (falls back to stand's first category).
 */
export function hourlyOccupancyByCategory(stands) {
  const cats = ['B', 'C', 'D', 'E', 'F']
  return Array.from({ length: 24 }, (_, hour) => {
    const t = hour * 60
    const row = { hour, B: 0, C: 0, D: 0, E: 0, F: 0, total: 0 }
    for (const s of stands) {
      if (s.status === 'blocked') continue
      const assignments = s.assignments || []
      for (const a of assignments) {
        const w = assignmentWindow(a); if (!w) continue
        if (w.arr <= t && t < w.free) {
          const sc = s.categories || [s.category || 'C']
          const ac = a.aircraftCategory || sc[0] || 'C'
          if (cats.includes(ac)) { row[ac]++; row.total++ }
          break
        }
      }
    }
    return row
  })
}

/** Per-hour occupancy counts (hour = 0–23). Assignments that cross midnight count for whatever hour they cover. */
export function hourlyOccupancy(stands) {
  const totalStands = stands.length
  return Array.from({ length: 24 }, (_, hour) => {
    const t = hour * 60
    let occupied = 0
    for (const s of stands) {
      if (s.status === 'blocked') continue
      const assignments = s.assignments || []
      for (const a of assignments) {
        const w = assignmentWindow(a); if (!w) continue
        if (w.arr <= t && t < w.free) { occupied++; break }
      }
    }
    return { hour, timeStr: `${String(hour).padStart(2, '0')}:00`, occupied, free: totalStands - occupied }
  })
}

/** Derive peak / high-load / quiet hours from hourly data. */
export function derivePeakWindows(hourly, totalStands) {
  if (!hourly.length) return { peak: null, high: null, quiet: null }
  const sorted = [...hourly].sort((a, b) => b.occupied - a.occupied)
  const peak = sorted[0]
  const quiet = sorted[sorted.length - 1]
  // "High load" = second-highest occupancy cluster (skip peak)
  const high = sorted.find(h => h.hour !== peak.hour) || null
  // Build 2-hour windows around each
  const win = (h) => {
    if (h == null) return null
    const start = h.hour, end = (h.hour + 2) % 24
    return {
      label: `${String(start).padStart(2, '0')}:00-${String(end).padStart(2, '0')}:00`,
      hour: h.hour,
      occupied: h.occupied,
      total: totalStands,
    }
  }
  return { peak: win(peak), high: win(high), quiet: win(quiet) }
}

/** Category availability at a given hour. Returns { B:{occ,total}, C:{...}, ... } */
export function categoryLoadAt(stands, hour) {
  const t = hour * 60
  const cats = ['B', 'C', 'D', 'E', 'F']
  const out = {}
  for (const k of cats) out[k] = { occ: 0, total: 0 }
  for (const s of stands) {
    const sc = s.categories || [s.category || 'C']
    for (const k of sc) if (out[k]) out[k].total++
    if (s.status === 'blocked') continue
    const assignments = s.assignments || []
    for (const a of assignments) {
      const w = assignmentWindow(a); if (!w) continue
      if (w.arr <= t && t < w.free) {
        const ac = a.aircraftCategory || sc[0] || 'C'
        if (out[ac]) out[ac].occ++
        break
      }
    }
  }
  return out
}

export function minToHHMM(min) {
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
