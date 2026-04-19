import { AlertTriangle, ChevronDown, List } from 'lucide-react'

// ── Mode toggle: [🔴 Live] [🔵 Simulation] ───────────────────
export function ModeToggle({ mode, onChange, compact = false }) {
  const liveActive = mode === 'live'
  const simActive = mode === 'simulation'
  return (
    <div style={{
      display: 'inline-flex', background: 'rgba(255,255,255,0.04)',
      border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6, padding: 2,
      gap: 2,
    }}>
      <button onClick={() => onChange('live')} title="Live mode" style={{
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
        padding: compact ? '3px 8px' : '4px 10px', borderRadius: 4, border: 'none',
        background: liveActive ? 'rgba(239,68,68,0.18)' : 'transparent',
        color: liveActive ? '#fca5a5' : '#94a3b8',
        fontSize: 11, fontWeight: 600,
      }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: liveActive ? '#ef4444' : '#64748b',
          boxShadow: liveActive ? '0 0 8px rgba(239,68,68,0.6)' : 'none',
        }} />
        Live
      </button>
      <button onClick={() => onChange('simulation')} title="Simulation mode" style={{
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer',
        padding: compact ? '3px 8px' : '4px 10px', borderRadius: 4, border: 'none',
        background: simActive ? 'rgba(59,130,246,0.18)' : 'transparent',
        color: simActive ? '#93c5fd' : '#94a3b8',
        fontSize: 11, fontWeight: 600,
      }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: simActive ? '#3b82f6' : '#64748b',
          boxShadow: simActive ? '0 0 8px rgba(59,130,246,0.6)' : 'none',
        }} />
        Simulation
      </button>
    </div>
  )
}

// ── "Pick a simulation" button — opens SimulationsPanel ──────
export function SimPickerButton({ sim, onOpen }) {
  return (
    <button onClick={onOpen} style={{
      display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
      padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(59,130,246,0.35)',
      background: 'rgba(59,130,246,0.12)', color: '#93c5fd',
      fontSize: 11, fontWeight: 600, maxWidth: 260,
    }}>
      <List size={12} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {sim ? sim.title : 'Select simulation…'}
      </span>
      <ChevronDown size={12} style={{ flexShrink: 0 }} />
    </button>
  )
}

// ── Day tabs: [3 ივლ] [4 ივლ] [5 ივლ] ───────────────────────
const MONTH_KA = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ']

export function formatDayLabel(ymd, long = false) {
  if (!ymd) return ''
  const d = new Date(ymd + 'T00:00:00')
  const m = long ? MONTH_KA[d.getMonth()] + 'ისი' : MONTH_KA[d.getMonth()]
  return `${d.getDate()} ${m}`
}

export function DayTabs({ dates = [], active, onChange }) {
  if (!dates.length) return null
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
      {dates.map(ymd => {
        const sel = ymd === active
        return (
          <button key={ymd} onClick={() => onChange(ymd)} style={{
            padding: '4px 10px', borderRadius: 14, fontSize: 11, fontWeight: 600,
            cursor: 'pointer', border: '1px solid',
            borderColor: sel ? 'rgba(59,130,246,0.55)' : 'rgba(255,255,255,0.08)',
            background: sel ? 'rgba(59,130,246,0.18)' : 'rgba(255,255,255,0.03)',
            color: sel ? '#93c5fd' : '#94a3b8',
            whiteSpace: 'nowrap',
          }}>
            {formatDayLabel(ymd)}
          </button>
        )
      })}
    </div>
  )
}

// ── Banner below top bar when in sim mode ────────────────────
export function SimulationBanner({ sim, dayKey }) {
  const dayLbl = formatDayLabel(dayKey, true)
  return (
    <div style={{
      background: 'linear-gradient(90deg, rgba(37,99,235,0.28), rgba(59,130,246,0.16))',
      borderBottom: '1px solid rgba(59,130,246,0.35)',
      padding: '6px 14px',
      display: 'flex', alignItems: 'center', gap: 10, color: '#e0e7ff',
      fontSize: 11, fontWeight: 500, flexShrink: 0,
    }}>
      <AlertTriangle size={13} color="#fbbf24" />
      <span style={{ fontWeight: 600 }}>SIMULATION MODE</span>
      <span style={{ color: '#94a3b8' }}>— Not affecting live data</span>
      {sim && (
        <>
          <span style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.15)', margin: '0 4px' }} />
          <span style={{ color: '#cbd5e1' }}>{sim.title}</span>
          {dayLbl && <span style={{ color: '#94a3b8' }}>· {dayLbl}</span>}
        </>
      )}
    </div>
  )
}
