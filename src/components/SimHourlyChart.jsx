import { useMemo } from 'react'
import { BarChart, Bar, XAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'

function barColor(pct) {
  if (pct >= 80) return '#ef4444'
  if (pct >= 60) return '#f97316'
  if (pct >= 30) return '#fbbf24'
  return '#34d399'
}

/**
 * Hourly occupancy bar chart (plain Recharts).
 * Each bar = total occupied stands in that hour, colored by load.
 * Current sim-time bar gets a white stroke to highlight it.
 */
export default function SimHourlyChart({ hourlyByCat = [], totalStands = 0, simMin, onJumpToMin }) {
  const chartData = useMemo(
    () => hourlyByCat.map(h => ({
      hour: `${String(h.hour).padStart(2, '0')}:00`,
      occupied: h.total,
    })),
    [hourlyByCat]
  )

  if (!chartData.length) return null

  const currentHour = `${String(Math.floor(simMin / 60)).padStart(2, '0')}:00`

  return (
    <div style={{
      flexShrink: 0,
      height: 80,
      background: 'rgba(10,20,40,0.95)',
      borderBottom: '1px solid rgba(255,255,255,0.08)',
      padding: '8px 0 0 0',
    }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
          onClick={(data) => {
            if (data?.activeLabel) {
              const hh = parseInt(data.activeLabel, 10)
              if (!Number.isNaN(hh)) onJumpToMin(hh * 60)
            }
          }}
        >
          <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.06)" />
          <XAxis
            dataKey="hour"
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tick={{ fontSize: 9, fill: 'rgba(255,255,255,0.4)' }}
            tickFormatter={(val) => (parseInt(val, 10) % 6 === 0 ? val : '')}
          />
          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.05)' }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null
              const val = payload[0].value
              const pct = totalStands > 0 ? Math.round((val / totalStands) * 100) : 0
              const col = pct >= 80 ? '#ef4444' : pct >= 60 ? '#f97316' : pct >= 30 ? '#fbbf24' : '#34d399'
              const tag = pct >= 80 ? ' ⛔' : pct >= 60 ? ' ⚠️' : ''
              return (
                <div style={{
                  background: 'rgba(10,15,30,0.97)',
                  border: '1px solid rgba(255,255,255,0.15)',
                  borderRadius: 8, padding: '6px 10px', fontSize: 11, color: 'white',
                }}>
                  <div style={{ fontWeight: 'bold' }}>{label}</div>
                  <div style={{ color: col }}>
                    {val}/{totalStands} occupied ({pct}%)
                    {tag}
                  </div>
                </div>
              )
            }}
          />
          <Bar dataKey="occupied" radius={[4, 4, 0, 0]}>
            {chartData.map((entry, index) => {
              const pct = totalStands > 0 ? (entry.occupied / totalStands) * 100 : 0
              const color = barColor(pct)
              const isCurrent = entry.hour === currentHour
              return (
                <Cell
                  key={index}
                  fill={color}
                  opacity={isCurrent ? 1 : 0.7}
                  stroke={isCurrent ? 'white' : 'none'}
                  strokeWidth={isCurrent ? 1.5 : 0}
                />
              )
            })}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
