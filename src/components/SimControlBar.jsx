import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Clock, ChevronDown, BarChart3, List } from 'lucide-react'
import { ModeToggle, SimPickerButton, formatDayLabel } from './SimModeControls'
import { minToHHMM } from '../utils/simAnalytics'
import PeakAnalysisPanel from './PeakAnalysisPanel'

/**
 * Single slim bar (≤40px) containing all sim controls in one row:
 *   [Live | Sim] [sim ▾] [day tabs] [inline slider + ⏱HH:MM] [Peak ▾]
 *
 * The peak analysis is a click-to-open dropdown popover — never permanently covers the map.
 */
export default function SimControlBar({
  mode, onModeChange,
  sim, onOpenSimPicker,
  dayKey, onSelectDay,
  simMin, onSimMinChange,
  hourly = [], totalStands = 0,
  peakStands, // stands for peak analysis (sm.effectiveStands pre-clock-overlay)
}) {
  const isSim = mode === 'simulation' && !!sim && !!dayKey
  const [peakOpen, setPeakOpen] = useState(false)
  const peakWrapRef = useRef(null)

  useEffect(() => {
    if (!peakOpen) return
    const onDocClick = (e) => {
      if (peakWrapRef.current && !peakWrapRef.current.contains(e.target)) setPeakOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [peakOpen])

  return (
    <div style={{
      flexShrink: 0, position: 'relative',
      height: 40, minHeight: 40,
      padding: '0 12px',
      background: mode === 'simulation'
        ? 'linear-gradient(90deg, rgba(30,64,175,0.25), rgba(37,99,235,0.15))'
        : 'rgba(15,23,42,0.85)',
      borderBottom: mode === 'simulation'
        ? '1px solid rgba(59,130,246,0.3)'
        : '1px solid rgba(255,255,255,0.06)',
      display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden',
    }}>
      <ModeToggle mode={mode} onChange={onModeChange} compact />

      {mode === 'simulation' && (
        <>
          <SimPickerButton sim={sim} onOpen={onOpenSimPicker} />

          {sim && (
            <span style={{
              display: 'flex', alignItems: 'center', gap: 4, fontSize: 10,
              color: '#fde68a', fontWeight: 600, whiteSpace: 'nowrap',
            }} title="Simulation — not affecting live data">
              <AlertTriangle size={11} color="#fbbf24" />
              SIM
            </span>
          )}

          {sim?.dates?.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
              {sim.dates.map(ymd => {
                const active = ymd === dayKey
                return (
                  <button key={ymd} onClick={() => onSelectDay(ymd)} style={{
                    padding: '3px 8px', borderRadius: 10, fontSize: 10, fontWeight: 600,
                    cursor: 'pointer', border: '1px solid',
                    borderColor: active ? 'rgba(59,130,246,0.55)' : 'rgba(255,255,255,0.08)',
                    background: active ? 'rgba(59,130,246,0.22)' : 'rgba(255,255,255,0.03)',
                    color: active ? '#93c5fd' : '#94a3b8',
                    whiteSpace: 'nowrap',
                  }}>
                    {formatDayLabel(ymd)}
                  </button>
                )
              })}
            </div>
          )}

          {isSim && (
            <>
              {/* Inline time slider */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 140 }}>
                <Clock size={12} color="#93c5fd" />
                <span style={{
                  fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color: '#e0e7ff',
                  minWidth: 44, textAlign: 'center',
                  background: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.3)',
                  borderRadius: 4, padding: '1px 6px',
                }}>{minToHHMM(simMin)}</span>
                <input
                  type="range" min="0" max="1439" step="1" value={simMin}
                  onChange={(e) => onSimMinChange(Number(e.target.value))}
                  style={{ flex: 1, minWidth: 80, accentColor: '#3b82f6' }}
                  className="tbs-slider"
                />
              </div>

              {/* Peak dropdown */}
              <div ref={peakWrapRef} style={{ position: 'relative', flexShrink: 0 }}>
                <button onClick={() => setPeakOpen(v => !v)}
                        title="Peak Analysis"
                        style={{
                          display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
                          padding: '4px 10px', borderRadius: 6,
                          background: peakOpen ? 'rgba(59,130,246,0.22)' : 'rgba(255,255,255,0.05)',
                          border: '1px solid ' + (peakOpen ? 'rgba(59,130,246,0.4)' : 'rgba(255,255,255,0.08)'),
                          color: '#cbd5e1', fontSize: 11, fontWeight: 600,
                        }}>
                  <BarChart3 size={12} />
                  Peak
                  <ChevronDown size={11} />
                </button>
                {peakOpen && peakStands && (
                  <div style={{
                    position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 120,
                    width: 340, maxWidth: '80vw',
                    background: '#0b1220', border: '1px solid rgba(59,130,246,0.35)',
                    borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
                  }}>
                    <PeakAnalysisPanel
                      stands={peakStands}
                      dayKey={dayKey}
                      onJumpToHour={(h) => { onSimMinChange(h * 60); setPeakOpen(false) }}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
