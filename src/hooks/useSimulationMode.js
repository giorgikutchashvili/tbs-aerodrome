import { useCallback, useEffect, useMemo, useState } from 'react'
import { onSimulationSnapshot } from '../firebase/firestore'

const LS_MODE = 'tbs.simMode'       // 'live' | 'simulation'
const LS_SIM_ID = 'tbs.simId'
const LS_DAY = 'tbs.simDay'

function readLS(key, fallback = null) {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
function writeLS(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { /* ignore */ }
}

/**
 * Shared simulation-mode state for AerodromeMap and VisualAnalytics.
 * Wraps a live-stands array; when in simulation mode with a sim + day selected,
 * overlays the sim day's stand assignments/status onto live stand metadata
 * (positions, categories, PBB) and exposes `effectiveStands` as the data source.
 */
export default function useSimulationMode(liveStands) {
  const [mode, setMode] = useState(() => readLS(LS_MODE, 'live'))
  const [simId, setSimId] = useState(() => readLS(LS_SIM_ID, null))
  const [dayKey, setDayKey] = useState(() => readLS(LS_DAY, null))
  const [sim, setSim] = useState(null)

  useEffect(() => { writeLS(LS_MODE, mode) }, [mode])
  useEffect(() => { writeLS(LS_SIM_ID, simId) }, [simId])
  useEffect(() => { writeLS(LS_DAY, dayKey) }, [dayKey])

  // Subscribe to the selected simulation doc
  useEffect(() => {
    if (mode !== 'simulation' || !simId) { setSim(null); return }
    const unsub = onSimulationSnapshot(simId, (s) => {
      setSim(s)
      if (s) {
        if (s.dates?.length) {
          if (!dayKey || dayKey === '__default' || !s.dates.includes(dayKey)) {
            setDayKey(s.dates[0])
          }
        } else {
          // Stand-only simulation (no dates): use a synthetic day key
          if (dayKey !== '__default') setDayKey('__default')
        }
      } else {
        setSimId(null); setDayKey(null)
      }
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, simId])

  const isSim = mode === 'simulation' && !!simId && !!dayKey && !!sim
  const dayStands = isSim ? (sim.days?.[dayKey]?.stands || {}) : null

  // Overlay sim data on live stand metadata (positions, categories, PBB come from live)
  const effectiveStands = useMemo(() => {
    if (!isSim) return liveStands
    return (liveStands || []).map(ls => {
      const simStand = dayStands[ls.id]
      if (simStand) {
        return {
          ...ls,
          assignments: simStand.assignments || [],
          status: simStand.status || 'free',
          flight: simStand.flight || null,
        }
      }
      return { ...ls, assignments: [], status: 'free', flight: null }
    })
  }, [isSim, liveStands, dayStands])

  const selectSim = useCallback((id) => {
    setSimId(id)
    setDayKey(null) // will be re-selected by snapshot effect
  }, [])

  const selectDay = useCallback((k) => setDayKey(k), [])

  const clearSim = useCallback(() => {
    setSimId(null)
    setDayKey(null)
    setSim(null)
  }, [])

  return {
    mode, setMode,
    simId, selectSim, clearSim,
    dayKey, selectDay,
    sim,
    isSim,
    effectiveStands,
  }
}
