import { useMemo } from 'react'
import { BarChart3 } from 'lucide-react'
import { hourlyOccupancy, derivePeakWindows, categoryLoadAt } from '../utils/simAnalytics'
import { formatDayLabel } from './SimModeControls'

const CAT_COLOR = { B: '#60a5fa', C: '#34d399', D: '#fbbf24', E: '#f87171', F: '#c084fc' }

function severity(occ, total) {
  if (total === 0) return { icon: '✅', color: '#22c55e' }
  const r = occ / total
  if (r >= 0.75) return { icon: '⛔', color: '#ef4444' }
  if (r >= 0.5) return { icon: '⚠️', color: '#eab308' }
  return { icon: '✅', color: '#22c55e' }
}

export default function PeakAnalysisPanel({ stands, dayKey, onJumpToHour }) {
  const total = stands.length
  const hourly = useMemo(() => hourlyOccupancy(stands), [stands])
  const { peak, high, quiet } = useMemo(() => derivePeakWindows(hourly, total), [hourly, total])
  const catLoad = useMemo(() => peak ? categoryLoadAt(stands, peak.hour) : null, [stands, peak])

  if (!peak) return null

  const row = (win, label, emoji) => {
    const sev = severity(win.occupied, total)
    return (
      <div
        role="button" tabIndex={0}
        onClick={() => onJumpToHour?.(win.hour)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px',
          borderRadius: 6, cursor: 'pointer',
          background: 'rgba(255,255,255,0.02)',
        }}
      >
        <span style={{ fontSize: 13 }}>{emoji}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600 }}>{label}</div>
          <div style={{ fontSize: 11, color: '#e6edf3', fontFamily: 'monospace' }}>
            {win.label}
            <span style={{ color: sev.color, marginLeft: 6, fontWeight: 700 }}>
              {win.occupied}/{total}
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{
      margin: '8px 10px 4px', padding: '10px 12px',
      background: 'linear-gradient(180deg, rgba(37,99,235,0.12), rgba(15,23,42,0.2))',
      border: '1px solid rgba(59,130,246,0.3)', borderRadius: 8,
      color: '#e6edf3', fontSize: 11,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <BarChart3 size={13} color="#93c5fd" />
        <span style={{ fontSize: 11, fontWeight: 700, color: '#e0e7ff' }}>
          {dayKey ? formatDayLabel(dayKey, true) : ''} — Peak Analysis
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {row(peak, 'Most Critical', '⛔')}
        {high && high.hour !== peak.hour && row(high, 'High load', '⚠️')}
        {quiet && quiet.hour !== peak.hour && row(quiet, 'Quietest', '✅')}
      </div>

      {catLoad && (
        <>
          <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '8px 0' }} />
          <div style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase',
                        letterSpacing: 0.5, fontWeight: 600, marginBottom: 4 }}>
            Category availability at {peak.label}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {Object.entries(catLoad).map(([k, v]) => {
              if (v.total === 0) return null
              const sev = severity(v.occ, v.total)
              return (
                <span key={k} style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 6px', borderRadius: 4,
                  background: 'rgba(255,255,255,0.04)',
                  border: `1px solid ${CAT_COLOR[k]}55`,
                }}>
                  <b style={{ color: CAT_COLOR[k] }}>{k}</b>
                  <span style={{ color: '#e6edf3', margin: '0 4px' }}>{v.occ}/{v.total}</span>
                  <span>{sev.icon}</span>
                </span>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
