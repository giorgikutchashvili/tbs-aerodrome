import { useMemo } from 'react'
import { Clock } from 'lucide-react'
import { minToHHMM } from '../utils/simAnalytics'

function barColor(occupied, total) {
  if (total === 0) return '#334155'
  const r = occupied / total
  if (r < 0.4) return '#22c55e'     // green
  if (r < 0.7) return '#eab308'     // yellow
  return '#ef4444'                   // red
}

export default function SimTimeSlider({ simMin, onChange, hourly = [], totalStands = 0 }) {
  const hh = minToHHMM(simMin)
  const currentHour = Math.floor(simMin / 60)

  // Derive max occupancy to scale bars
  const maxOcc = useMemo(() => Math.max(1, ...hourly.map(h => h.occupied)), [hourly])

  return (
    <div style={{
      padding: '8px 14px',
      background: 'rgba(15,23,42,0.85)',
      borderBottom: '1px solid rgba(255,255,255,0.06)',
      display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0,
    }}>
      {/* Top row: time + range */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Clock size={13} color="#93c5fd" />
        <span style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase',
                       letterSpacing: 0.5, fontWeight: 600 }}>Sim clock</span>
        <span style={{
          fontFamily: 'monospace', fontSize: 16, fontWeight: 700, color: '#e0e7ff',
          minWidth: 62, textAlign: 'center',
          background: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.3)',
          borderRadius: 6, padding: '2px 8px',
        }}>{hh}</span>
        <input
          type="range" min="0" max="1439" step="1" value={simMin}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ flex: 1, accentColor: '#3b82f6' }}
          className="tbs-slider"
        />
        <span style={{ fontSize: 10, color: '#64748b', fontFamily: 'monospace' }}>00:00 – 23:59</span>
      </div>

      {/* Mini hourly bar chart — clicking a bar jumps slider to that hour */}
      {hourly.length > 0 && (
        <div style={{
          display: 'flex', alignItems: 'flex-end', gap: 1, height: 28, padding: '0 2px',
          borderTop: '1px dashed rgba(255,255,255,0.06)', paddingTop: 4,
        }}>
          {hourly.map(h => {
            const pct = (h.occupied / maxOcc) * 100
            const active = h.hour === currentHour
            return (
              <button
                key={h.hour}
                onClick={() => onChange(h.hour * 60)}
                title={`${h.timeStr} — ${h.occupied}/${totalStands} occupied`}
                style={{
                  flex: 1, height: '100%', padding: 0, border: 'none',
                  background: 'transparent', cursor: 'pointer',
                  display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
                  position: 'relative',
                }}
              >
                <div style={{
                  width: '100%',
                  height: `${Math.max(4, pct)}%`,
                  background: barColor(h.occupied, totalStands),
                  opacity: active ? 1 : 0.55,
                  borderRadius: 1,
                  boxShadow: active ? '0 0 8px rgba(59,130,246,0.8)' : 'none',
                  outline: active ? '1px solid #3b82f6' : 'none',
                }} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
