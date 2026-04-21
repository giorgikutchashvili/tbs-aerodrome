import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                'July', 'August', 'September', 'October', 'November', 'December']

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function parseYmd(s) {
  if (!s) return null
  const [y, m, d] = s.split('-').map(Number)
  if (!y) return null
  return new Date(y, m - 1, d)
}
function daysBetween(a, b) {
  const ms = (new Date(b.getFullYear(), b.getMonth(), b.getDate())
            - new Date(a.getFullYear(), a.getMonth(), a.getDate()))
  return Math.round(ms / 86400000)
}

/**
 * Two-click date-range calendar. First click = start, second click = end.
 * Clicking a third time restarts from that date. Range may span months.
 * Passing `value = { from, to }` (YYYY-MM-DD strings) pre-selects a range.
 * `onChange({ from, to })` fires after every change; either field may be null.
 */
export default function DateRangeCalendar({ value, onChange }) {
  const from = parseYmd(value?.from)
  const to = parseYmd(value?.to)
  const [cursor, setCursor] = useState(() => from || new Date())

  const year = cursor.getFullYear()
  const month = cursor.getMonth()

  const grid = useMemo(() => {
    const first = new Date(year, month, 1)
    const startDay = (first.getDay() + 6) % 7 // Mon=0
    const lastDate = new Date(year, month + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < startDay; i++) cells.push(null)
    for (let d = 1; d <= lastDate; d++) cells.push(new Date(year, month, d))
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
  }, [year, month])

  const handleClick = (d) => {
    if (!from || (from && to)) {
      onChange({ from: ymd(d), to: null })
    } else {
      // have from, no to — set range
      const a = from, b = d
      const start = a < b ? a : b
      const end = a < b ? b : a
      onChange({ from: ymd(start), to: ymd(end) })
    }
  }

  const clear = () => onChange({ from: null, to: null })

  const inRange = (d) => {
    if (!d || !from) return false
    if (!to) return ymd(d) === ymd(from)
    return d >= from && d <= to
  }
  const isEdge = (d) => d && (ymd(d) === ymd(from) || (to && ymd(d) === ymd(to)))

  const btnNav = {
    width: 26, height: 26, borderRadius: 5,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)',
    color: '#cbd5e1', cursor: 'pointer', padding: 0,
  }

  const rangeLength = from && to ? daysBetween(from, to) + 1 : from ? 1 : 0

  return (
    <div style={{
      background: 'rgba(15,23,42,0.8)', borderRadius: 8, padding: 10,
      border: '1px solid rgba(255,255,255,0.08)',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <button type="button" onClick={() => setCursor(new Date(year, month - 1, 1))} style={btnNav}>
          <ChevronLeft size={14} />
        </button>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#e6edf3' }}>
          {MONTHS[month]} {year}
        </span>
        <button type="button" onClick={() => setCursor(new Date(year, month + 1, 1))} style={btnNav}>
          <ChevronRight size={14} />
        </button>
      </div>

      {/* Weekdays */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 4 }}>
        {WEEKDAYS.map(w => (
          <span key={w} style={{ textAlign: 'center', fontSize: 9, color: '#64748b',
                                 textTransform: 'uppercase', fontWeight: 600 }}>{w}</span>
        ))}
      </div>

      {/* Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
        {grid.map((d, i) => {
          if (!d) return <span key={i} />
          const sel = isEdge(d)
          const within = inRange(d) && !sel
          return (
            <button
              key={i} type="button"
              onClick={() => handleClick(d)}
              style={{
                aspectRatio: '1', padding: 0, border: 'none', borderRadius: 5,
                fontSize: 11, fontWeight: sel ? 700 : 500, cursor: 'pointer',
                color: sel ? '#fff' : within ? '#93c5fd' : '#cbd5e1',
                background: sel ? '#3b82f6'
                  : within ? 'rgba(59,130,246,0.18)'
                  : 'transparent',
              }}>
              {d.getDate()}
            </button>
          )
        })}
      </div>

      {/* Footer — range summary + clear */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.06)',
        fontSize: 11, color: '#94a3b8',
      }}>
        <span>
          {from
            ? to
              ? <><b style={{ color: '#e6edf3' }}>{value.from}</b> → <b style={{ color: '#e6edf3' }}>{value.to}</b>
                  <span style={{ color: '#64748b' }}> · {rangeLength} day{rangeLength !== 1 ? 's' : ''}</span></>
              : <><b style={{ color: '#e6edf3' }}>{value.from}</b>
                  <span style={{ color: '#64748b' }}> — pick end</span></>
            : <span style={{ color: '#64748b' }}>No dates (optional)</span>}
        </span>
        {from && (
          <button type="button" onClick={clear} style={{
            display: 'flex', alignItems: 'center', gap: 3,
            padding: '2px 6px', borderRadius: 4,
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
            color: '#cbd5e1', cursor: 'pointer', fontSize: 10,
          }}>
            <X size={10} /> Clear
          </button>
        )}
      </div>
    </div>
  )
}

/** Expand a {from, to} range into an array of YYYY-MM-DD strings (inclusive). Returns [] if invalid. */
export function expandRange({ from, to }) {
  const a = parseYmd(from), b = parseYmd(to || from)
  if (!a || !b) return []
  const out = []
  const d = new Date(a)
  while (d <= b) {
    out.push(ymd(d))
    d.setDate(d.getDate() + 1)
  }
  return out
}
