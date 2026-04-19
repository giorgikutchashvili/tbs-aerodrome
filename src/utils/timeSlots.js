// ═══════════════════════════════════════════════════════════
// Time-based stand availability engine
// Pure functions — no React/Firebase dependencies
// ═══════════════════════════════════════════════════════════

const BUFFER_MIN = 15

/** Convert "HH:MM" to minutes since midnight */
export function timeToMin(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null
  const [h, m] = hhmm.split(':').map(Number)
  if (isNaN(h) || isNaN(m)) return null
  return h * 60 + m
}

/** Convert minutes since midnight to "HH:MM" */
export function minToTime(min) {
  if (min == null || isNaN(min)) return ''
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Get current time as minutes since midnight */
export function nowMin() {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

/** Today's date as YYYY-MM-DD */
export function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

/** Generate unique slot ID */
export function slotId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

// ── Overlap detection ──────────────────────────────────────
/**
 * Check if two time ranges overlap.
 * Each range is [startMin, endMin] in minutes. Handles midnight wrap.
 */
function rangesOverlap(s1, e1, s2, e2) {
  // Normalize: if end < start, it wraps past midnight
  if (e1 <= s1) e1 += 1440
  if (e2 <= s2) e2 += 1440
  return s1 < e2 && s2 < e1
}

/**
 * Check if two assignment slots overlap (including buffer).
 * Returns true if they conflict.
 */
export function slotsOverlap(slotA, slotB, buffer = BUFFER_MIN) {
  const a1 = timeToMin(slotA.eta || slotA.arrival)
  const a2 = timeToMin(slotA.etd || slotA.departure)
  const b1 = timeToMin(slotB.eta || slotB.arrival)
  const b2 = timeToMin(slotB.etd || slotB.departure)
  if (a1 == null || a2 == null || b1 == null || b2 == null) return false
  return rangesOverlap(a1, a2 + buffer, b1, b2 + buffer)
}

// ── Status computation ─────────────────────────────────────
/**
 * Compute a stand's display status from its assignments array.
 * Returns { status, activeFlight, nextFlight }
 */
export function computeStandStatus(assignments, now = new Date()) {
  if (!assignments || !assignments.length) return { status: 'free', activeFlight: null, nextFlight: null }

  const n = now.getHours() * 60 + now.getMinutes()
  const today = now.toISOString().slice(0, 10)

  // Filter to today's assignments (or undated ones)
  const todaySlots = assignments.filter(a => !a.date || a.date === today)

  // Check for blocked
  const blocked = todaySlots.find(a => a.type === 'blocked')
  if (blocked) return { status: 'blocked', activeFlight: blocked, nextFlight: null }

  // Check for active (current time falls within [eta, freeAt])
  let active = null
  let nearest = null
  let nearestDist = Infinity

  for (const slot of todaySlots) {
    if (slot.status === 'completed') continue
    const start = timeToMin(slot.eta || slot.arrival)
    const end = timeToMin(slot.etd || slot.departure)
    if (start == null || end == null) continue

    const freeAt = end + BUFFER_MIN
    let adjStart = start, adjEnd = freeAt
    if (adjEnd <= adjStart) adjEnd += 1440

    // Check if active now
    let adjNow = n
    if (adjEnd > 1440 && adjNow < adjStart) adjNow += 1440

    if (adjNow >= adjStart && adjNow < adjEnd) {
      active = slot
    } else if (start > n || (start < n && start + 1440 - n < nearestDist)) {
      // Future slot
      const dist = start >= n ? start - n : start + 1440 - n
      if (dist < nearestDist) { nearest = slot; nearestDist = dist }
    }
  }

  if (active) {
    const st = active.isViolation ? 'violation' : 'occupied'
    return { status: st, activeFlight: active, nextFlight: nearest }
  }
  if (nearest) {
    return { status: 'scheduled', activeFlight: null, nextFlight: nearest }
  }
  return { status: 'free', activeFlight: null, nextFlight: null }
}

// ── Conflict checking ──────────────────────────────────────
/**
 * Find all existing slots that conflict with a proposed new slot.
 * Returns array of conflicting slots.
 */
export function findConflicts(assignments, newSlot, buffer = BUFFER_MIN) {
  if (!assignments || !assignments.length) return []
  const today = newSlot.date || todayStr()
  return assignments.filter(a => {
    if (a.status === 'completed') return false
    if (a.date && a.date !== today) return false
    return slotsOverlap(a, newSlot, buffer)
  })
}

// ── Free windows ───────────────────────────────────────────
/**
 * Find free time windows on a stand for today.
 * Returns array of { from: "HH:MM", to: "HH:MM", fromMin, toMin }
 */
export function findFreeWindows(assignments, dayStartMin = 0, dayEndMin = 1440) {
  if (!assignments || !assignments.length) {
    return [{ from: minToTime(dayStartMin), to: minToTime(dayEndMin), fromMin: dayStartMin, toMin: dayEndMin }]
  }

  const today = todayStr()
  const slots = assignments
    .filter(a => (!a.date || a.date === today) && a.status !== 'completed')
    .map(a => {
      const s = timeToMin(a.eta || a.arrival) || 0
      const e = (timeToMin(a.etd || a.departure) || 0) + BUFFER_MIN
      return { s, e: e <= s ? e + 1440 : e }
    })
    .sort((a, b) => a.s - b.s)

  const windows = []
  let cursor = dayStartMin

  for (const slot of slots) {
    if (slot.s > cursor) {
      windows.push({ from: minToTime(cursor), to: minToTime(slot.s), fromMin: cursor, toMin: slot.s })
    }
    cursor = Math.max(cursor, slot.e)
  }
  if (cursor < dayEndMin) {
    windows.push({ from: minToTime(cursor), to: minToTime(dayEndMin), fromMin: cursor, toMin: dayEndMin })
  }
  return windows
}

// ── Compatible stands finder ───────────────────────────────
/**
 * Find stands compatible with a given aircraft class + time window.
 * Returns { free: [...standIds], soonFree: [...{ standId, freeAt }], conflicting: [...standIds] }
 */
export function findCompatibleStands(allStands, aircraftClass, eta, etd, excludeId = null) {
  const free = [], soonFree = [], conflicting = []
  const probe = { eta, etd }

  for (const stand of allStands) {
    if (stand.id === excludeId) continue
    const cats = stand.categories || [stand.category || 'C']
    if (aircraftClass && !cats.includes(aircraftClass)) continue // wrong category

    const assignments = stand.assignments || []
    const conflicts = findConflicts(assignments, probe)

    if (conflicts.length === 0) {
      free.push(stand)
    } else {
      // Check if it becomes free soon
      const latestEnd = Math.max(...conflicts.map(c => {
        const e = timeToMin(c.etd || c.departure)
        return e != null ? e + BUFFER_MIN : 0
      }))
      if (latestEnd > 0) {
        soonFree.push({ stand, freeAt: minToTime(latestEnd) })
      } else {
        conflicting.push(stand)
      }
    }
  }

  return { free, soonFree, conflicting }
}

// ── Assignment ↔ legacy flight converter ───────────────────
/**
 * Convert a time-slot to the legacy flight object shape
 * so existing UI code (progress bars, display cards) works unchanged.
 */
export function slotToFlight(slot) {
  if (!slot) return null
  return {
    callsign: slot.callsign || slot.flightNo || '',
    aircraft: slot.aircraft || slot.aircraftType || '',
    aircraftName: slot.aircraftName || slot.aircraftDescription || '',
    aircraftCategory: slot.aircraftCategory || slot.class || '',
    airline: slot.airline || '',
    airlineCode: slot.airlineCode || '',
    route: slot.route || '',
    eta: slot.eta || slot.arrival || '',
    etd: slot.etd || slot.departure || '',
    isViolation: slot.isViolation || false,
    note: slot.note || '',
    assignedAt: slot.assignedAt || '',
  }
}

/**
 * Build a timeline data array for today (for mini-timeline visualization).
 * Returns array of { startPct, widthPct, status, label }
 * where pct is relative to a 24-hour day.
 */
export function buildTimeline(assignments) {
  const today = todayStr()
  const slots = (assignments || [])
    .filter(a => (!a.date || a.date === today) && a.status !== 'completed' && a.type !== 'blocked')
    .map(a => {
      const s = timeToMin(a.eta || a.arrival) || 0
      let e = (timeToMin(a.etd || a.departure) || 0) + BUFFER_MIN
      if (e <= s) e += 1440
      const status = a.isViolation ? 'violation' : (a.status === 'active' || a.type === 'occupied' ? 'occupied' : 'scheduled')
      return { s, e, status, label: a.callsign || a.flightNo || '' }
    })
    .sort((a, b) => a.s - b.s)

  const result = []
  let cursor = 0
  for (const slot of slots) {
    if (slot.s > cursor) {
      result.push({ startPct: (cursor / 1440) * 100, widthPct: ((slot.s - cursor) / 1440) * 100, status: 'free', label: '' })
    }
    result.push({ startPct: (slot.s / 1440) * 100, widthPct: ((slot.e - slot.s) / 1440) * 100, status: slot.status, label: slot.label })
    cursor = slot.e
  }
  if (cursor < 1440) {
    result.push({ startPct: (cursor / 1440) * 100, widthPct: ((1440 - cursor) / 1440) * 100, status: 'free', label: '' })
  }
  return result
}
