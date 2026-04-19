import { db } from './config'
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy, limit, where, writeBatch, serverTimestamp,
  addDoc, runTransaction,
} from 'firebase/firestore'
import { computeStandStatus, slotToFlight, findConflicts, slotId } from '../utils/timeSlots'
import { resolveBlocks, STANDS_CONFIG } from '../data/standsConfig'

// ── Collection refs ────────────────────────────────────────
const standsCol     = () => collection(db, 'stands')
const shiftsCol     = () => collection(db, 'shifts')
const shiftHistCol  = () => collection(db, 'shiftHistory')
const historyCol    = () => collection(db, 'history')
const settingsDoc   = () => doc(db, 'settings', 'map')

// ── Daily history snapshots ────────────────────────────────
/** Save a snapshot of the current state for today's date. Each change overwrites the day's document. */
export async function saveHistorySnapshot(stands, eventLog) {
  const today = new Date().toISOString().slice(0, 10) // YYYY-MM-DD
  const ref = doc(db, 'history', today)
  const snapshot = stands.map(s => ({
    id: s.id,
    apron: s.apron || '',
    categories: s.categories || [s.category || 'C'],
    status: s.status || 'free',
    hasPBB: s.hasPBB || false,
    flight: s.flight || null,
    assignments: s.assignments || [],
  }))
  // Merge: we want to accumulate events across the day and keep the latest stands snapshot
  try {
    const existing = await getDoc(ref)
    const prev = existing.exists() ? (existing.data().events || []) : []
    const events = [...prev, ...(eventLog || [])].slice(-1000) // cap at 1000 events/day
    await setDoc(ref, {
      date: today,
      stands: snapshot,
      events,
      updatedAt: serverTimestamp(),
    }, { merge: false })
  } catch (err) {
    console.error('Failed to save history snapshot:', err)
  }
}

/** Add a single event to today's history without re-saving stands. */
export async function appendHistoryEvent(event) {
  const today = new Date().toISOString().slice(0, 10)
  const ref = doc(db, 'history', today)
  try {
    const existing = await getDoc(ref)
    if (existing.exists()) {
      const events = [...(existing.data().events || []), event].slice(-1000)
      await updateDoc(ref, { events, updatedAt: serverTimestamp() })
    } else {
      await setDoc(ref, { date: today, stands: [], events: [event], updatedAt: serverTimestamp() })
    }
  } catch (err) {
    console.error('Failed to append history event:', err)
  }
}

/** Real-time listener for history entries (sorted desc by date). */
export function onHistorySnapshot(callback) {
  return onSnapshot(historyCol(), (snap) => {
    const list = []
    snap.forEach(d => list.push({ id: d.id, ...d.data() }))
    list.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    callback(list)
  })
}

// ═══════════════════════════════════════════════════════════
// STANDS
// ═══════════════════════════════════════════════════════════

/** Real-time listener for all stands. Returns unsubscribe fn. */
export function onStandsSnapshot(callback) {
  return onSnapshot(standsCol(), (snap) => {
    const stands = []
    snap.forEach(d => stands.push({ id: d.id, ...d.data() }))
    callback(stands)
  })
}

/** Update a single stand (partial merge). */
export async function updateStand(standId, data) {
  const ref = doc(db, 'stands', standId)
  // Remove undefined values — Firestore doesn't accept them
  const clean = Object.fromEntries(
    Object.entries(data).filter(([, v]) => v !== undefined)
  )
  await updateDoc(ref, { ...clean, updatedAt: serverTimestamp() })
}

/** Update stand position only. */
export async function updateStandPosition(standId, x, y) {
  await updateDoc(doc(db, 'stands', standId), { x, y, updatedAt: serverTimestamp() })
}

// ── Time-slot based assignment operations ──────────────────

/** Add an assignment slot to a stand (transactional). Applies linked-stand blocks. */
export async function addAssignment(standId, slot) {
  const ref = doc(db, 'stands', standId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Stand not found')
    const data = snap.data()
    const assignments = [...(data.assignments || []), { ...slot, id: slot.id || slotId() }]
    const { status, activeFlight } = computeStandStatus(assignments)
    tx.update(ref, {
      assignments,
      status,
      flight: slotToFlight(activeFlight),
      updatedAt: serverTimestamp(),
    })
  })
  // Apply linked blocks as a separate batch (outside the transaction — each block is an independent stand doc)
  const cfg = STANDS_CONFIG[standId]
  const cls = slot.aircraftCategory
  const { blocks, bothOccupied } = resolveBlocks(cfg, cls)
  if (blocks.length > 0) {
    const batch = writeBatch(db)
    for (const blockedId of blocks) {
      batch.update(doc(db, 'stands', blockedId), {
        status: bothOccupied ? 'occupied' : 'blocked_linked',
        blockedBy: standId,
        linkedReason: `Linked block — Stand ${standId} in use`,
        flight: bothOccupied
          ? { ...slotToFlight({ ...slot }), linkedFrom: standId }
          : { note: `Linked to ${standId}`, linkedFrom: standId },
        updatedAt: serverTimestamp(),
      })
    }
    await batch.commit().catch(err => console.error('Linked block failed:', err))
  }
}

/** Remove an assignment slot from a stand (transactional). Releases linked blocks when stand is empty. */
export async function removeAssignment(standId, assignmentId) {
  const ref = doc(db, 'stands', standId)
  let nowEmpty = false
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Stand not found')
    const data = snap.data()
    const assignments = (data.assignments || []).filter(a => a.id !== assignmentId)
    const { status, activeFlight } = computeStandStatus(assignments)
    nowEmpty = assignments.length === 0
    tx.update(ref, {
      assignments,
      status,
      flight: slotToFlight(activeFlight),
      updatedAt: serverTimestamp(),
    })
  })
  // When this stand has no more assignments, clear linked blocks it created
  if (nowEmpty) await clearLinkedBlocksFrom(standId)
}

/** Release any stands currently marked `blocked_linked` (or occupied-via-link) by `standId`. */
export async function clearLinkedBlocksFrom(standId) {
  const q = query(standsCol(), where('blockedBy', '==', standId))
  const snap = await getDocs(q)
  if (snap.empty) return
  const batch = writeBatch(db)
  snap.forEach(d => {
    batch.update(d.ref, {
      status: 'free',
      blockedBy: null,
      linkedReason: null,
      flight: null,
      updatedAt: serverTimestamp(),
    })
  })
  await batch.commit()
}

/** Refresh a stand's status/flight from its assignments array. */
export async function refreshStandStatus(standId) {
  const ref = doc(db, 'stands', standId)
  const snap = await getDoc(ref)
  if (!snap.exists()) return
  const data = snap.data()
  if (!data.assignments || !data.assignments.length) return
  const { status, activeFlight } = computeStandStatus(data.assignments)
  if (status !== data.status) {
    await updateDoc(ref, { status, flight: slotToFlight(activeFlight), updatedAt: serverTimestamp() })
  }
}

/** Batch-refresh all stands that have assignments. */
export async function refreshAllStandStatuses() {
  const snap = await getDocs(standsCol())
  const batch = writeBatch(db)
  let changes = 0
  snap.forEach(d => {
    const data = d.data()
    if (!data.assignments || !data.assignments.length) return
    const { status, activeFlight } = computeStandStatus(data.assignments)
    if (status !== data.status) {
      batch.update(d.ref, { status, flight: slotToFlight(activeFlight), updatedAt: serverTimestamp() })
      changes++
    }
  })
  if (changes > 0) await batch.commit()
  return changes
}

/**
 * Push categories + linked-block metadata from STANDS_CONFIG to every stand doc.
 * Preserves assignments, status, flight, and position.
 * Returns { updated, skipped } counts.
 */
export async function batchUpdateStandsConfig(standsConfig) {
  const snap = await getDocs(standsCol())
  const batch = writeBatch(db)
  let updated = 0, skipped = 0
  snap.forEach(d => {
    const cfg = standsConfig[d.id]
    if (!cfg) { skipped++; return }
    batch.update(d.ref, {
      categories: cfg.categories || ['C'],
      category: cfg.categories?.[0] || 'C',
      hasPBB: !!cfg.isPBB,
      linkedBlocks: cfg.linkedBlocks || null,
      linkedBlocksByClass: cfg.linkedBlocksByClass || null,
      bothOccupied: !!cfg.bothOccupied,
      blockWhen: cfg.blockWhen || null,
      updatedAt: serverTimestamp(),
    })
    updated++
  })
  if (updated > 0) await batch.commit()
  return { updated, skipped }
}

/** Batch update all stand positions (for lock layout). */
export async function batchUpdatePositions(positions) {
  // positions = [{ id, x, y }, ...]
  const batch = writeBatch(db)
  positions.forEach(({ id, x, y }) => {
    batch.update(doc(db, 'stands', id), { x, y })
  })
  await batch.commit()
}

/** Set a stand document (full overwrite for seeding). */
export async function setStand(standId, data) {
  await setDoc(doc(db, 'stands', standId), data)
}

// ═══════════════════════════════════════════════════════════
// MAP SETTINGS (shared across operators)
// ═══════════════════════════════════════════════════════════

/** Real-time listener for map settings. */
export function onSettingsSnapshot(callback) {
  return onSnapshot(settingsDoc(), (snap) => {
    callback(snap.exists() ? snap.data() : null)
  })
}

/** Update shared map settings. */
export async function updateSettings(data) {
  await setDoc(settingsDoc(), { ...data, updatedAt: serverTimestamp() }, { merge: true })
}

// ═══════════════════════════════════════════════════════════
// SHIFTS
// ═══════════════════════════════════════════════════════════

/** Get the currently active shift (status === 'active'). */
export function onActiveShiftSnapshot(callback) {
  const q = query(shiftsCol(), where('status', '==', 'active'), limit(1))
  return onSnapshot(q, (snap) => {
    if (snap.empty) { callback(null); return }
    const d = snap.docs[0]
    callback({ id: d.id, ...d.data() })
  })
}

/** Start a new shift. */
export async function createShift(data) {
  const ref = await addDoc(shiftsCol(), {
    ...data,
    status: 'active',
    events: [],
    createdAt: serverTimestamp(),
  })
  return ref.id
}

/** End a shift — mark closed, store summary. */
export async function closeShift(shiftId, summary, incomingOperators) {
  const endTime = new Date().toISOString()

  // Close current shift
  await updateDoc(doc(db, 'shifts', shiftId), {
    status: 'closed',
    endTime,
    summary,
    incomingOperators,
    closedAt: serverTimestamp(),
  })

  // Copy to shiftHistory for the history view
  const shiftSnap = await getDoc(doc(db, 'shifts', shiftId))
  if (shiftSnap.exists()) {
    await addDoc(shiftHistCol(), { ...shiftSnap.data(), shiftId })
  }

  return endTime
}

/** Log an event to the active shift. */
export async function logShiftEventFS(shiftId, type, detail) {
  if (!shiftId) return
  const ref = doc(db, 'shifts', shiftId)
  const snap = await getDoc(ref)
  if (!snap.exists()) return
  const events = snap.data().events || []
  events.push({ type, detail, time: new Date().toISOString() })
  await updateDoc(ref, { events })
}

/** Get shift history (most recent first). */
export function onShiftHistorySnapshot(callback) {
  const q = query(shiftHistCol(), orderBy('createdAt', 'desc'), limit(50))
  return onSnapshot(q, (snap) => {
    const list = []
    snap.forEach(d => list.push({ id: d.id, ...d.data() }))
    callback(list)
  })
}

// ═══════════════════════════════════════════════════════════
// SEED DATA
// ═══════════════════════════════════════════════════════════

/** Seed all stands to Firestore. */
export async function seedStands(standsArray) {
  const batch = writeBatch(db)
  standsArray.forEach(s => {
    batch.set(doc(db, 'stands', s.id), {
      id: s.id,
      name: s.name || s.id,
      apron: s.apron,
      categories: s.categories || [s.category] || ['C'],
      category: s.category || 'C',
      x: s.x,
      y: s.y,
      hasPBB: s.hasPBB || false,
      status: 'free',
      flight: null,
      createdAt: serverTimestamp(),
    })
  })
  await batch.commit()
}

/** Seed flights collection. Firestore batches max 500, so chunk. */
export async function seedFlights(flightsArray) {
  const chunks = []
  for (let i = 0; i < flightsArray.length; i += 400) {
    chunks.push(flightsArray.slice(i, i + 400))
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db)
    chunk.forEach(f => {
      batch.set(doc(db, 'flights', f.id), f)
    })
    await batch.commit()
  }
}

/** Seed airlines collection. */
export async function seedAirlines(airlinesArray) {
  // May exceed 500, use chunked batches
  const chunks = []
  for (let i = 0; i < airlinesArray.length; i += 400) {
    chunks.push(airlinesArray.slice(i, i + 400))
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db)
    chunk.forEach(a => { batch.set(doc(db, 'airlines', a.code), a) })
    await batch.commit()
  }
}

/** Seed aircraft types collection. Chunked for >500 rows. */
export async function seedAircraftTypes(typesArray) {
  const chunks = []
  for (let i = 0; i < typesArray.length; i += 400) {
    chunks.push(typesArray.slice(i, i + 400))
  }
  for (const chunk of chunks) {
    const batch = writeBatch(db)
    chunk.forEach(t => { batch.set(doc(db, 'aircraftTypes', t.icao), t) })
    await batch.commit()
  }
}

/** Seed default map settings. */
export async function seedSettings(settings) {
  await setDoc(settingsDoc(), { ...settings, createdAt: serverTimestamp() })
}

/** Check if stands collection already has data. */
export async function isSeeded() {
  const snap = await getDocs(query(standsCol(), limit(1)))
  return !snap.empty
}

// ═══════════════════════════════════════════════════════════
// SIMULATIONS — isolated from live stands
//
// Schema: /simulations/{simId}
//   {
//     title, createdAt, dates: ["2026-07-03", ...],
//     days: {
//       "2026-07-03": { stands: { "109": { assignments, status, flight } } }
//     }
//   }
// ═══════════════════════════════════════════════════════════

const simulationsCol = () => collection(db, 'simulations')
const simulationDoc = (simId) => doc(db, 'simulations', simId)

/** Real-time listener for all simulations (id + metadata only). */
export function onSimulationsSnapshot(callback) {
  return onSnapshot(simulationsCol(), (snap) => {
    const list = []
    snap.forEach(d => {
      const data = d.data()
      list.push({
        id: d.id,
        title: data.title || '(untitled)',
        dates: data.dates || [],
        createdAt: data.createdAt || null,
      })
    })
    list.sort((a, b) => {
      const ta = a.createdAt?.seconds || 0
      const tb = b.createdAt?.seconds || 0
      return tb - ta
    })
    callback(list)
  })
}

/** Real-time listener for a single simulation (full doc). */
export function onSimulationSnapshot(simId, callback) {
  if (!simId) return () => {}
  return onSnapshot(simulationDoc(simId), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null)
  })
}

/** Create a new simulation. dates = array of YYYY-MM-DD strings. */
export async function createSimulation({ title, dates }) {
  const days = {}
  dates.forEach(d => { days[d] = { stands: {} } })
  const ref = await addDoc(simulationsCol(), {
    title: title || 'Untitled simulation',
    dates,
    days,
    createdAt: serverTimestamp(),
  })
  return ref.id
}

/** Delete a simulation. */
export async function deleteSimulation(simId) {
  await deleteDoc(simulationDoc(simId))
}

/** Duplicate a simulation under a new title; returns new simId. */
export async function duplicateSimulation(simId, newTitle) {
  const snap = await getDoc(simulationDoc(simId))
  if (!snap.exists()) throw new Error('Simulation not found')
  const src = snap.data()
  const ref = await addDoc(simulationsCol(), {
    title: newTitle || `${src.title} (copy)`,
    dates: src.dates || [],
    days: src.days || {},
    createdAt: serverTimestamp(),
  })
  return ref.id
}

/** Rename a simulation. */
export async function renameSimulation(simId, title) {
  await updateDoc(simulationDoc(simId), { title, updatedAt: serverTimestamp() })
}

/** Add an assignment to a stand within a simulation day (transactional, with linked-block apply). */
export async function addSimAssignment(simId, dayKey, standId, slot) {
  const ref = simulationDoc(simId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Simulation not found')
    const data = snap.data()
    const days = data.days || {}
    const day = days[dayKey] || { stands: {} }
    const stands = day.stands || {}
    const current = stands[standId] || { assignments: [], status: 'free', flight: null }
    const assignments = [...(current.assignments || []), { ...slot, id: slot.id || slotId() }]
    const { status, activeFlight } = computeStandStatus(assignments)

    const update = {
      [`days.${dayKey}.stands.${standId}`]: {
        assignments,
        status,
        flight: slotToFlight(activeFlight),
      },
      updatedAt: serverTimestamp(),
    }

    // Linked blocks — same doc, so bundle into the same transaction
    const cfg = STANDS_CONFIG[standId]
    const { blocks, bothOccupied } = resolveBlocks(cfg, slot.aircraftCategory)
    for (const blockedId of blocks) {
      update[`days.${dayKey}.stands.${blockedId}`] = {
        assignments: [], // linked-blocked stands hold no assignments themselves
        status: bothOccupied ? 'occupied' : 'blocked_linked',
        flight: bothOccupied
          ? { ...slotToFlight({ ...slot }), linkedFrom: standId }
          : { note: `Linked to ${standId}`, linkedFrom: standId },
        blockedBy: standId,
      }
    }
    tx.update(ref, update)
  })
}

/** Remove an assignment from a simulation-day stand (transactional). Clears linked blocks when empty. */
export async function removeSimAssignment(simId, dayKey, standId, assignmentId) {
  const ref = simulationDoc(simId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Simulation not found')
    const data = snap.data()
    const dayStands = data.days?.[dayKey]?.stands || {}
    const current = dayStands[standId] || { assignments: [] }
    const assignments = (current.assignments || []).filter(a => a.id !== assignmentId)
    const { status, activeFlight } = computeStandStatus(assignments)

    const update = {
      [`days.${dayKey}.stands.${standId}`]: {
        assignments,
        status,
        flight: slotToFlight(activeFlight),
      },
      updatedAt: serverTimestamp(),
    }

    // If now empty, release any linked blocks this stand created within this day
    if (assignments.length === 0) {
      for (const [id, s] of Object.entries(dayStands)) {
        if (s?.blockedBy === standId) {
          update[`days.${dayKey}.stands.${id}`] = {
            assignments: [],
            status: 'free',
            flight: null,
            blockedBy: null,
          }
        }
      }
    }
    tx.update(ref, update)
  })
}

/** Partial update to a sim-day stand (e.g. set status=blocked, clear assignments). */
export async function updateSimStand(simId, dayKey, standId, partial) {
  const ref = simulationDoc(simId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) throw new Error('Simulation not found')
    const data = snap.data()
    const current = data.days?.[dayKey]?.stands?.[standId] || { assignments: [], status: 'free', flight: null }
    const next = {
      assignments: current.assignments || [],
      status: current.status || 'free',
      flight: current.flight || null,
      ...partial,
    }
    tx.update(ref, {
      [`days.${dayKey}.stands.${standId}`]: next,
      updatedAt: serverTimestamp(),
    })
  })
}
