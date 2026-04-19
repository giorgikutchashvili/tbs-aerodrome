import { useState, useEffect, useMemo, useCallback, Fragment } from 'react'
import { db } from '../firebase/config'
import { collection, getDocs, onSnapshot, query, where, orderBy } from 'firebase/firestore'
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, LineChart, Line,
  AreaChart, Area, RadialBarChart, RadialBar, PolarGrid, PolarAngleAxis,
} from 'recharts'
import {
  BarChart3, Clock, Users, Plane, AlertTriangle, Filter, Download,
  Loader2, ChevronDown, ChevronUp, Search, TrendingUp
} from 'lucide-react'

const STATUS_COLORS = { free: '#22c55e', occupied: '#ef4444', scheduled: '#eab308', blocked: '#6b7280', violation: '#f97316' }
const CAT_COLORS = { B: '#60a5fa', C: '#34d399', D: '#fbbf24', E: '#f87171', F: '#c084fc' }

const TOOLTIP_STYLE = {
  contentStyle: { background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, color: '#e2e8f0' }
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return '0h 0m'
  return Math.floor(ms / 3600000) + 'h ' + Math.floor((ms % 3600000) / 60000) + 'm'
}

function formatTime(ts) {
  if (!ts) return '—'
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatDate(ts) {
  if (!ts) return '—'
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts)
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function toJsDate(ts) {
  if (!ts) return null
  if (ts.toDate) return ts.toDate()
  if (ts.seconds) return new Date(ts.seconds * 1000)
  return new Date(ts)
}

// ─── Live Tab ────────────────────────────────────────────────────────────────

function LiveTab() {
  const [stands, setStands] = useState([])
  const [activeShift, setActiveShift] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [sortCol, setSortCol] = useState('id')
  const [sortDir, setSortDir] = useState('asc')
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchText, setSearchText] = useState('')

  useEffect(() => {
    let unsubStands, unsubShift
    try {
      unsubStands = onSnapshot(collection(db, 'stands'), snap => {
        setStands(snap.docs.map(d => ({ id: d.id, ...d.data() })))
        setLoading(false)
      }, err => {
        console.error('Stands snapshot error:', err)
        setError('Failed to load stands')
        setLoading(false)
      })

      const shiftQ = query(collection(db, 'shifts'), where('status', '==', 'active'))
      unsubShift = onSnapshot(shiftQ, snap => {
        setActiveShift(snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() })
      }, err => {
        console.error('Shift snapshot error:', err)
      })
    } catch (err) {
      console.error(err)
      setError('Failed to load data')
      setLoading(false)
    }
    return () => { unsubStands && unsubStands(); unsubShift && unsubShift() }
  }, [])

  // Elapsed time counter for active shift
  useEffect(() => {
    if (!activeShift?.startTime) return
    const tick = () => {
      const start = toJsDate(activeShift.startTime)
      if (start) setElapsed(Date.now() - start.getTime())
    }
    tick()
    const iv = setInterval(tick, 1000)
    return () => clearInterval(iv)
  }, [activeShift])

  const statusCounts = useMemo(() => {
    const c = { free: 0, occupied: 0, scheduled: 0, blocked: 0, violation: 0 }
    stands.forEach(s => { if (c[s.status] !== undefined) c[s.status]++ })
    return c
  }, [stands])

  const occupancyPct = useMemo(() => {
    if (!stands.length) return 0
    return Math.round(((statusCounts.occupied + statusCounts.scheduled) / stands.length) * 100)
  }, [stands, statusCounts])

  const pieData = useMemo(() =>
    Object.entries(statusCounts).filter(([, v]) => v > 0).map(([k, v]) => ({ name: k, value: v })),
    [statusCounts]
  )

  const categoryBarData = useMemo(() => {
    const cats = {}
    stands.forEach(s => {
      const cat = (s.categories && s.categories[0]) || s.category || 'Unknown'
      if (!cats[cat]) cats[cat] = { category: cat, occupied: 0, free: 0 }
      if (s.status === 'occupied') cats[cat].occupied++
      else if (s.status === 'free') cats[cat].free++
    })
    return Object.values(cats).sort((a, b) => a.category.localeCompare(b.category))
  }, [stands])

  // Live category occupancy — counts occupied per aircraft class from real-time stand data
  const catOccupancy = useMemo(() => {
    const CLASS_LIST = ['B', 'C', 'D', 'E', 'F']
    const FILLS = { B: '#60a5fa', C: '#34d399', D: '#fbbf24', E: '#f97316', F: '#ef4444' }
    // Count total stands that accept each class + occupied per class
    const totals = {}, occupied = {}
    CLASS_LIST.forEach(c => { totals[c] = 0; occupied[c] = 0 })
    stands.forEach(s => {
      const cats = s.categories || [s.category || 'C']
      cats.forEach(c => { if (totals[c] !== undefined) totals[c]++ })
      if (s.status === 'occupied' || s.status === 'scheduled' || s.status === 'violation') {
        const ac = s.flight?.aircraftCategory || (s.categories && s.categories[0]) || s.category || 'C'
        if (occupied[ac] !== undefined) occupied[ac]++
      }
    })
    return CLASS_LIST.map(c => ({
      class: c, name: `Class ${c}`, occupied: occupied[c], total: totals[c], fill: FILLS[c],
      pct: totals[c] > 0 ? Math.round((occupied[c] / totals[c]) * 100) : 0,
    }))
  }, [stands])

  // Stacked area chart: category occupancy per hour during current shift
  const shiftHourlyCatData = useMemo(() => {
    if (!activeShift?.startTime) return []
    const start = toJsDate(activeShift.startTime)
    if (!start) return []
    const startH = start.getHours()
    const nowH = new Date().getHours()
    const endH = nowH < startH ? nowH + 24 : nowH

    const data = []
    for (let h = startH; h <= endH; h++) {
      const hh = h % 24
      const label = `${String(hh).padStart(2, '0')}:00`
      const hourMin = hh * 60
      const row = { hour: label, B: 0, C: 0, D: 0, E: 0, F: 0 }

      stands.forEach(s => {
        const assignments = s.assignments || []
        // Also check the legacy flight field for stands without assignments array
        const slots = assignments.length > 0 ? assignments : (s.flight?.eta && s.flight?.etd ? [{
          eta: s.flight.eta, etd: s.flight.etd, aircraftCategory: s.flight.aircraftCategory,
        }] : [])

        slots.forEach(slot => {
          const arr = slot.eta || slot.arrival
          const dep = slot.etd || slot.departure
          if (!arr || !dep) return
          const [ah, am] = arr.split(':').map(Number)
          const [dh, dm] = dep.split(':').map(Number)
          if (isNaN(ah) || isNaN(dh)) return
          const arrMin = ah * 60 + (am || 0)
          let freeMin = dh * 60 + (dm || 0) + 15 // +15 buffer
          if (freeMin <= arrMin) freeMin += 1440

          let adjHour = hourMin
          if (freeMin > 1440 && adjHour < arrMin) adjHour += 1440

          if (adjHour >= arrMin && adjHour < freeMin) {
            const cls = slot.aircraftCategory || slot.class || (s.categories && s.categories[0]) || 'C'
            if (row[cls] !== undefined) row[cls]++
          }
        })
      })
      data.push(row)
    }
    return data
  }, [stands, activeShift])

  const filteredStands = useMemo(() => {
    let list = [...stands]
    if (statusFilter !== 'all') list = list.filter(s => s.status === statusFilter)
    if (searchText) list = list.filter(s => s.id.toLowerCase().includes(searchText.toLowerCase()))
    list.sort((a, b) => {
      let va, vb
      if (sortCol === 'id') { va = a.id; vb = b.id }
      else if (sortCol === 'status') { va = a.status || ''; vb = b.status || '' }
      else if (sortCol === 'apron') { va = a.apron || ''; vb = b.apron || '' }
      else { va = a.id; vb = b.id }
      if (va < vb) return sortDir === 'asc' ? -1 : 1
      if (va > vb) return sortDir === 'asc' ? 1 : -1
      return 0
    })
    return list
  }, [stands, statusFilter, searchText, sortCol, sortDir])

  const handleSort = col => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
  }

  const SortIcon = ({ col }) => {
    if (sortCol !== col) return null
    return sortDir === 'asc' ? <ChevronUp size={14} className="inline ml-1" /> : <ChevronDown size={14} className="inline ml-1" />
  }

  if (loading) return <div className="flex items-center justify-center min-h-[40vh]"><Loader2 className="animate-spin text-sky-400" size={32} /></div>
  if (error) return <div className="flex items-center justify-center min-h-[40vh] text-red-400">{error}</div>

  const shiftEvents = activeShift?.events || []
  const shiftAircraft = shiftEvents.filter(e => e.type === 'assign').length
  const shiftViolations = shiftEvents.filter(e => e.type === 'violation').length

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <SummaryCard label="Total" value={stands.length} color="white" />
        <SummaryCard label="Free" value={statusCounts.free} color={STATUS_COLORS.free} />
        <SummaryCard label="Occupied" value={statusCounts.occupied} color={STATUS_COLORS.occupied} />
        <SummaryCard label="Scheduled" value={statusCounts.scheduled} color={STATUS_COLORS.scheduled} />
        <SummaryCard label="Blocked" value={statusCounts.blocked} color={STATUS_COLORS.blocked} />
        <SummaryCard label="Violations" value={statusCounts.violation} color={STATUS_COLORS.violation} />
      </div>

      {/* Occupancy bar */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
        <div className="flex justify-between text-sm text-slate-300 mb-2">
          <span>Occupancy</span>
          <span className="font-semibold">{occupancyPct}%</span>
        </div>
        <div className="w-full h-3 bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${occupancyPct}%`,
              background: `linear-gradient(to right, #22c55e, ${occupancyPct > 70 ? '#ef4444' : '#eab308'})`
            }}
          />
        </div>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Radial Bar — Occupancy by Category */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Occupancy by Category</h3>
          <p className="text-xs text-slate-500 mb-4">Occupied stands per aircraft category</p>
          <ResponsiveContainer width="100%" height={300}>
            <RadialBarChart innerRadius="20%" outerRadius="90%" data={
              categoryBarData.map(d => ({
                name: `Cat ${d.category}`,
                value: d.occupied,
                total: d.occupied + d.free,
                fill: CAT_COLORS[d.category] || '#94a3b8',
              })).reverse()
            } startAngle={90} endAngle={-270}>
              <PolarGrid gridType="circle" stroke="#1e293b" />
              <PolarAngleAxis type="number" domain={[0, 'auto']} tick={false} />
              <RadialBar dataKey="value" background={{ fill: 'rgba(255,255,255,0.04)' }} cornerRadius={4} />
              <Tooltip content={({ payload }) => {
                if (!payload?.[0]) return null
                const d = payload[0].payload
                return (
                  <div className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs">
                    <p className="font-semibold text-white">{d.name}</p>
                    <p className="text-slate-300">Occupied: <span className="font-bold">{d.value}</span> / {d.total}</p>
                  </div>
                )
              }} />
              <Legend
                layout="vertical" verticalAlign="middle" align="right"
                wrapperStyle={{ fontSize: 11, color: '#94a3b8', lineHeight: '20px' }}
                formatter={(val, entry) => <span style={{ color: entry.color }}>{val}</span>}
              />
            </RadialBarChart>
          </ResponsiveContainer>
        </div>

        {/* Radial Bar — Live Category Occupancy */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Live Category Occupancy</h3>
          <p className="text-xs text-slate-500 mb-3">Occupied stands by aircraft class — right now</p>
          <ResponsiveContainer width="100%" height={260}>
            <RadialBarChart innerRadius="18%" outerRadius="85%"
              data={[...catOccupancy].reverse()}
              startAngle={90} endAngle={-270}>
              <PolarGrid gridType="circle" stroke="#1e293b" />
              <PolarAngleAxis type="number" domain={[0, 'auto']} tick={false} />
              <RadialBar dataKey="occupied" background={{ fill: 'rgba(255,255,255,0.04)' }} cornerRadius={4} />
              <Tooltip content={({ payload }) => {
                if (!payload?.[0]) return null
                const d = payload[0].payload
                return (
                  <div className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs shadow-lg">
                    <p className="font-semibold text-white">Class {d.class}</p>
                    <p className="text-slate-300">{d.occupied} occupied out of {d.total} compatible stands ({d.pct}%)</p>
                  </div>
                )
              }} />
              <Legend
                layout="vertical" verticalAlign="middle" align="right"
                wrapperStyle={{ fontSize: 11, color: '#94a3b8', lineHeight: '22px' }}
                formatter={(val, entry) => {
                  const d = catOccupancy.find(c => c.name === val)
                  return <span style={{ color: entry.color }}>{val} {d ? `${d.occupied}/${d.total}` : ''}</span>
                }}
              />
            </RadialBarChart>
          </ResponsiveContainer>
          {/* Summary badges row */}
          <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-slate-700/30">
            {catOccupancy.map(c => (
              <div key={c.class} className="flex items-center gap-2 rounded-lg px-3 py-1.5"
                style={{ background: `${c.fill}10`, border: `1px solid ${c.fill}30` }}>
                <span className="text-xs font-bold" style={{ color: c.fill }}>{c.class}</span>
                <span className="text-xs text-slate-300 font-semibold">{c.occupied}/{c.total}</span>
                <div className="w-12 h-1.5 rounded-full overflow-hidden" style={{ background: `${c.fill}20` }}>
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${c.pct}%`, background: c.fill }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Stacked Area — Category Occupancy This Shift */}
      {shiftHourlyCatData.length > 0 && (
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Category Occupancy This Shift</h3>
          <p className="text-xs text-slate-500 mb-4">Occupied stands per hour by aircraft class</p>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={shiftHourlyCatData}>
              <defs>
                {[['B','#60a5fa'],['C','#34d399'],['D','#fbbf24'],['E','#f97316'],['F','#ef4444']].map(([k,c]) => (
                  <linearGradient key={k} id={`gradCat${k}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.4}/>
                    <stop offset="95%" stopColor={c} stopOpacity={0.05}/>
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="hour" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip
                contentStyle={{ background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, color: '#e2e8f0' }}
                labelStyle={{ color: '#94a3b8', fontWeight: 600, marginBottom: 4 }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
              <Area type="monotone" dataKey="F" stackId="1" stroke="#ef4444" fill="url(#gradCatF)" strokeWidth={1.5} fillOpacity={0.4} name="Class F" />
              <Area type="monotone" dataKey="E" stackId="1" stroke="#f97316" fill="url(#gradCatE)" strokeWidth={1.5} fillOpacity={0.4} name="Class E" />
              <Area type="monotone" dataKey="D" stackId="1" stroke="#fbbf24" fill="url(#gradCatD)" strokeWidth={1.5} fillOpacity={0.4} name="Class D" />
              <Area type="monotone" dataKey="C" stackId="1" stroke="#34d399" fill="url(#gradCatC)" strokeWidth={1.5} fillOpacity={0.4} name="Class C" />
              <Area type="monotone" dataKey="B" stackId="1" stroke="#60a5fa" fill="url(#gradCatB)" strokeWidth={1.5} fillOpacity={0.4} name="Class B" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Current Shift */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-6">
        <h3 className="text-sm font-medium text-slate-300 mb-4 flex items-center gap-2"><Clock size={16} /> Current Shift</h3>
        {activeShift ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <span className="text-slate-500 text-xs">Type</span>
              <p className="text-white text-lg">{activeShift.type === 'night' ? '🌙 Night' : '☀️ Day'}</p>
            </div>
            <div>
              <span className="text-slate-500 text-xs">Operators</span>
              <p className="text-white text-sm">{(activeShift.operators || []).join(', ') || '—'}</p>
            </div>
            <div>
              <span className="text-slate-500 text-xs">Start Time</span>
              <p className="text-white text-sm">{formatTime(activeShift.startTime)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-xs">Elapsed</span>
              <p className="text-white text-sm font-mono">{formatDuration(elapsed)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-xs">Aircraft Handled</span>
              <p className="text-white text-lg font-semibold">{shiftAircraft}</p>
            </div>
            <div>
              <span className="text-slate-500 text-xs">Violations</span>
              <p className="text-orange-400 text-lg font-semibold">{shiftViolations}</p>
            </div>
          </div>
        ) : (
          <p className="text-slate-500 text-sm text-center py-6">No active shift</p>
        )}
      </div>

      {/* Live Stands Table */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
          <h3 className="text-sm font-medium text-slate-300 flex items-center gap-2"><Plane size={16} /> Live Stands</h3>
          <div className="flex flex-wrap gap-2 ml-auto">
            {['all', 'free', 'occupied', 'scheduled', 'blocked'].map(s => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-3 py-1 rounded-full text-xs capitalize transition-colors ${statusFilter === s ? 'bg-sky-500/20 text-sky-400 border border-sky-500/50' : 'bg-slate-800 text-slate-400 border border-slate-700/50 hover:bg-slate-700'}`}
              >{s}</button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input type="text" placeholder="Search stand..." value={searchText} onChange={e => setSearchText(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700/50 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500/50 w-40" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-400 text-xs border-b border-slate-700/50">
                <th className="text-left p-2 cursor-pointer select-none" onClick={() => handleSort('id')}>Stand ID <SortIcon col="id" /></th>
                <th className="text-left p-2 cursor-pointer select-none" onClick={() => handleSort('apron')}>Apron <SortIcon col="apron" /></th>
                <th className="text-left p-2">Categories</th>
                <th className="text-left p-2 cursor-pointer select-none" onClick={() => handleSort('status')}>Status <SortIcon col="status" /></th>
                <th className="text-left p-2">Airline</th>
                <th className="text-left p-2">Flight No</th>
                <th className="text-left p-2">Aircraft</th>
                <th className="text-left p-2">Arrival</th>
                <th className="text-left p-2">Departure</th>
                <th className="text-left p-2">Free At</th>
              </tr>
            </thead>
            <tbody>
              {filteredStands.length === 0 ? (
                <tr><td colSpan={10} className="text-center text-slate-500 py-8">No stands found</td></tr>
              ) : filteredStands.map(stand => {
                const fl = stand.flight || {}
                const etd = fl.etd ? toJsDate(fl.etd) : null
                const freeAt = (stand.status === 'occupied' && etd) ? new Date(etd.getTime() + 15 * 60000) : null
                const cats = stand.categories || (stand.category ? [stand.category] : [])
                return (
                  <tr key={stand.id} className="border-b border-slate-800/50 hover:bg-slate-800/50">
                    <td className="p-2 font-medium text-white">{stand.id}</td>
                    <td className="p-2 text-slate-300">{stand.apron || '—'}</td>
                    <td className="p-2">
                      <div className="flex gap-1 flex-wrap">
                        {cats.map(c => <span key={c} className="px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ background: CAT_COLORS[c] || '#64748b', color: '#000' }}>{c}</span>)}
                        {cats.length === 0 && <span className="text-slate-500">—</span>}
                      </div>
                    </td>
                    <td className="p-2">
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium capitalize" style={{ background: (STATUS_COLORS[stand.status] || '#64748b') + '22', color: STATUS_COLORS[stand.status] || '#94a3b8' }}>
                        {stand.status || '—'}
                      </span>
                    </td>
                    <td className="p-2 text-slate-300">{fl.airline || fl.airlineCode || '—'}</td>
                    <td className="p-2 text-slate-300">{fl.callsign || '—'}</td>
                    <td className="p-2 text-slate-300">{fl.aircraft || '—'}</td>
                    <td className="p-2 text-slate-300">{fl.eta ? formatTime(fl.eta) : '—'}</td>
                    <td className="p-2 text-slate-300">{fl.etd ? formatTime(fl.etd) : '—'}</td>
                    <td className="p-2 text-slate-300">{freeAt ? freeAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ─── History Tab ─────────────────────────────────────────────────────────────

function HistoryTab() {
  const [shifts, setShifts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    async function load() {
      try {
        let snap
        try {
          const q = query(collection(db, 'shifts'), where('status', '==', 'closed'), orderBy('startTime', 'desc'))
          snap = await getDocs(q)
        } catch (indexErr) {
          console.error('Index error, falling back to client sort:', indexErr)
          snap = await getDocs(collection(db, 'shifts'))
        }
        const all = snap.docs.map(d => ({ id: d.id, ...d.data() }))
          .filter(s => s.status === 'closed')
          .sort((a, b) => {
            const ta = toJsDate(a.startTime)
            const tb = toJsDate(b.startTime)
            return (tb?.getTime() || 0) - (ta?.getTime() || 0)
          })
        setShifts(all)
      } catch (err) {
        console.error('Failed to load shifts:', err)
        setError('Failed to load shift history')
      }
      setLoading(false)
    }
    load()
  }, [])

  const filtered = useMemo(() => {
    let list = [...shifts]
    if (typeFilter !== 'all') list = list.filter(s => s.type === typeFilter)
    if (dateFrom) {
      const from = new Date(dateFrom)
      list = list.filter(s => { const d = toJsDate(s.startTime); return d && d >= from })
    }
    if (dateTo) {
      const to = new Date(dateTo + 'T23:59:59')
      list = list.filter(s => { const d = toJsDate(s.startTime); return d && d <= to })
    }
    return list
  }, [shifts, typeFilter, dateFrom, dateTo])

  const stats = useMemo(() => {
    let totalAircraft = 0, totalViolations = 0
    const standUse = {}, airlineUse = {}
    filtered.forEach(s => {
      const assigned = s.summary?.assigned ?? (s.events || []).filter(e => e.type === 'assign').length
      const violations = s.summary?.violations ?? (s.events || []).filter(e => e.type === 'violation').length
      totalAircraft += assigned
      totalViolations += violations
      ;(s.events || []).forEach(e => {
        const sid = e.detail?.standId || e.standId
        if (sid) standUse[sid] = (standUse[sid] || 0) + 1
        const al = e.detail?.flight?.airline || e.detail?.flight?.airlineCode || e.detail?.airline
        if (al) airlineUse[al] = (airlineUse[al] || 0) + 1
      })
    })
    const mostStand = Object.entries(standUse).sort((a, b) => b[1] - a[1])[0]
    const mostAirline = Object.entries(airlineUse).sort((a, b) => b[1] - a[1])[0]
    return {
      totalShifts: filtered.length,
      totalAircraft,
      avgAircraft: filtered.length ? Math.round(totalAircraft / filtered.length * 10) / 10 : 0,
      totalViolations,
      mostStand: mostStand ? mostStand[0] : '—',
      mostAirline: mostAirline ? mostAirline[0] : '—',
    }
  }, [filtered])

  const aircraftByShiftData = useMemo(() =>
    filtered.map(s => ({
      name: formatDate(s.startTime),
      aircraft: s.summary?.assigned ?? (s.events || []).filter(e => e.type === 'assign').length,
      fill: s.type === 'night' ? '#6366f1' : '#eab308',
      type: s.type,
    })).reverse(),
    [filtered]
  )

  const topStandsData = useMemo(() => {
    const map = {}
    filtered.forEach(s => (s.events || []).forEach(e => {
      const sid = e.detail?.standId || e.standId
      if (sid) map[sid] = (map[sid] || 0) + 1
    }))
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count }))
  }, [filtered])

  const violationPieData = useMemo(() => {
    const normal = stats.totalAircraft - stats.totalViolations
    return [
      { name: 'Normal', value: Math.max(normal, 0) },
      { name: 'Violations', value: stats.totalViolations },
    ].filter(d => d.value > 0)
  }, [stats])

  const handleReset = () => { setDateFrom(''); setDateTo(''); setTypeFilter('all') }

  const exportCSV = useCallback(() => {
    const header = 'Date,Type,Operators,Duration,Aircraft,Violations\n'
    const rows = filtered.map(s => {
      const d = toJsDate(s.startTime)
      const end = toJsDate(s.endTime)
      const dur = d && end ? end.getTime() - d.getTime() : 0
      const assigned = s.summary?.assigned ?? (s.events || []).filter(e => e.type === 'assign').length
      const viol = s.summary?.violations ?? (s.events || []).filter(e => e.type === 'violation').length
      return `"${d ? d.toLocaleString() : ''}","${s.type || ''}","${(s.operators || []).join(', ')}","${formatDuration(dur)}",${assigned},${viol}`
    }).join('\n')
    const blob = new Blob([header + rows], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'shift_history.csv'; a.click()
    URL.revokeObjectURL(url)
  }, [filtered])

  if (loading) return <div className="flex items-center justify-center min-h-[40vh]"><Loader2 className="animate-spin text-sky-400" size={32} /></div>
  if (error) return <div className="flex items-center justify-center min-h-[40vh] text-red-400">{error}</div>

  const EVENT_COLORS = { assign: '#22c55e', remove: '#ef4444', block: '#6b7280', violation: '#f97316' }

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="text-xs text-slate-500 block mb-1">Date From</label>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
            className="bg-slate-800 border border-slate-700/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500/50" />
        </div>
        <div>
          <label className="text-xs text-slate-500 block mb-1">Date To</label>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
            className="bg-slate-800 border border-slate-700/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500/50" />
        </div>
        <div>
          <label className="text-xs text-slate-500 block mb-1">Shift Type</label>
          <div className="flex gap-1">
            {['all', 'day', 'night'].map(t => (
              <button key={t} onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 rounded-lg text-xs capitalize ${typeFilter === t ? 'bg-sky-500/20 text-sky-400 border border-sky-500/50' : 'bg-slate-800 text-slate-400 border border-slate-700/50 hover:bg-slate-700'}`}
              >{t}</button>
            ))}
          </div>
        </div>
        <button onClick={handleReset} className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-400 border border-slate-700/50 hover:bg-slate-700">Reset</button>
        <button onClick={exportCSV} className="px-3 py-1.5 rounded-lg text-xs bg-sky-500/20 text-sky-400 border border-sky-500/50 hover:bg-sky-500/30 flex items-center gap-1 ml-auto">
          <Download size={14} /> Export CSV
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <SummaryCard label="Total Shifts" value={stats.totalShifts} color="#38bdf8" />
        <SummaryCard label="Aircraft Handled" value={stats.totalAircraft} color="#22c55e" />
        <SummaryCard label="Avg per Shift" value={stats.avgAircraft} color="#60a5fa" />
        <SummaryCard label="Violations" value={stats.totalViolations} color="#f97316" />
        <SummaryCard label="Most Used Stand" value={stats.mostStand} color="#c084fc" small />
        <SummaryCard label="Busiest Airline" value={stats.mostAirline} color="#fbbf24" small />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Area Chart — Stand Occupancy Over Time */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-medium text-slate-300">Stand Occupancy Over Time</h3>
              <p className="text-xs text-slate-500">Occupied stands and violations per day</p>
            </div>
            <div className="flex gap-1">
              {[{l:'7d',d:7},{l:'30d',d:30},{l:'90d',d:90}].map(r => {
                const isActive = (() => {
                  if (!dateFrom) return r.d === 30
                  const diff = Math.round((Date.now() - new Date(dateFrom).getTime()) / 86400000)
                  return Math.abs(diff - r.d) < 2
                })()
                return (
                  <button key={r.l} onClick={() => {
                    const from = new Date(Date.now() - r.d * 86400000).toISOString().slice(0,10)
                    setDateFrom(from); setDateTo('')
                  }} className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${isActive ? 'bg-sky-500/20 text-sky-400 border border-sky-500/50' : 'bg-slate-800 text-slate-400 border border-slate-700/50 hover:bg-slate-700'}`}>
                    {r.l}
                  </button>
                )
              })}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={(() => {
              // Aggregate occupied + violations per day from filtered shifts
              const byDate = {}
              filtered.forEach(s => {
                const d = toJsDate(s.startTime)
                if (!d) return
                const key = d.toISOString().slice(0,10)
                if (!byDate[key]) byDate[key] = { date: key, occupied: 0, violations: 0 }
                byDate[key].occupied += s.summary?.assigned ?? (s.events||[]).filter(e=>e.type==='assign').length
                byDate[key].violations += s.summary?.violations ?? (s.events||[]).filter(e=>e.type==='violation').length
              })
              return Object.values(byDate).sort((a,b) => a.date.localeCompare(b.date))
                .map(d => ({ ...d, date: d.date.slice(5) })) // MM-DD format
            })()}>
              <defs>
                <linearGradient id="histGradOcc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.35}/>
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0.02}/>
                </linearGradient>
                <linearGradient id="histGradViol" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f97316" stopOpacity={0.35}/>
                  <stop offset="95%" stopColor="#f97316" stopOpacity={0.02}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip {...TOOLTIP_STYLE} />
              <Area type="monotone" dataKey="occupied" stroke="#ef4444" fill="url(#histGradOcc)" strokeWidth={2} name="Occupied" />
              <Area type="monotone" dataKey="violations" stroke="#f97316" fill="url(#histGradViol)" strokeWidth={2} name="Violations" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Radial Bar — Category Distribution (History) */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Occupancy by Category</h3>
          <p className="text-xs text-slate-500 mb-4">Total assignments by aircraft category in period</p>
          <ResponsiveContainer width="100%" height={300}>
            <RadialBarChart innerRadius="20%" outerRadius="90%" data={(() => {
              const cats = { B:0, C:0, D:0, E:0, F:0 }
              filtered.forEach(s => (s.events||[]).forEach(e => {
                if (e.type !== 'assign') return
                // Try to extract category from event detail
                const cat = e.detail?.class || e.detail?.aircraftCategory
                if (cat && cats[cat] !== undefined) cats[cat]++
                else cats['C']++ // default to C if unknown
              }))
              return Object.entries(cats).filter(([,v])=>v>0).map(([k,v])=>({
                name: `Cat ${k}`, value: v, fill: CAT_COLORS[k] || '#94a3b8'
              })).reverse()
            })()} startAngle={90} endAngle={-270}>
              <PolarGrid gridType="circle" stroke="#1e293b" />
              <PolarAngleAxis type="number" domain={[0,'auto']} tick={false} />
              <RadialBar dataKey="value" background={{ fill:'rgba(255,255,255,0.04)' }} cornerRadius={4} />
              <Tooltip content={({ payload }) => {
                if (!payload?.[0]) return null
                const d = payload[0].payload
                return <div className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs"><p className="font-semibold text-white">{d.name}</p><p className="text-slate-300">Assignments: <span className="font-bold">{d.value}</span></p></div>
              }} />
              <Legend layout="vertical" verticalAlign="middle" align="right" wrapperStyle={{ fontSize:11, color:'#94a3b8', lineHeight:'20px' }}
                formatter={(val, entry) => <span style={{ color: entry.color }}>{val}</span>} />
            </RadialBarChart>
          </ResponsiveContainer>
        </div>

        {/* Top 10 Stands — keep as horizontal bar */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Top 10 Most Used Stands</h3>
          <p className="text-xs text-slate-500 mb-4">Stand usage frequency in selected period</p>
          {topStandsData.length === 0 ? (
            <p className="text-slate-500 text-sm text-center py-12">No event data available</p>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={topStandsData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#64748b" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="name" stroke="#64748b" fontSize={11} width={50} />
                <Tooltip {...TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#60a5fa" name="Usage" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Stacked Area — Daily Category Distribution */}
      {filtered.length > 0 && (
        <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300 mb-1">Category Occupancy Over Time</h3>
          <p className="text-xs text-slate-500 mb-4">Daily stand assignments by aircraft class</p>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={(() => {
              const byDate = {}
              filtered.forEach(s => {
                const d = toJsDate(s.startTime)
                if (!d) return
                const key = d.toISOString().slice(0, 10)
                if (!byDate[key]) byDate[key] = { date: key.slice(5), B: 0, C: 0, D: 0, E: 0, F: 0 }
                ;(s.events || []).forEach(e => {
                  if (e.type !== 'assign') return
                  const cls = e.detail?.class || e.detail?.aircraftCategory || 'C'
                  if (byDate[key][cls] !== undefined) byDate[key][cls]++
                  else byDate[key]['C']++
                })
              })
              return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))
            })()}>
              <defs>
                {[['B','#60a5fa'],['C','#34d399'],['D','#fbbf24'],['E','#f97316'],['F','#ef4444']].map(([k,c]) => (
                  <linearGradient key={k} id={`histGradCat${k}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.4}/>
                    <stop offset="95%" stopColor={c} stopOpacity={0.05}/>
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip
                contentStyle={{ background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, color: '#e2e8f0' }}
                labelStyle={{ color: '#94a3b8', fontWeight: 600, marginBottom: 4 }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
              <Area type="monotone" dataKey="F" stackId="1" stroke="#ef4444" fill="url(#histGradCatF)" strokeWidth={1.5} fillOpacity={0.4} name="Class F" />
              <Area type="monotone" dataKey="E" stackId="1" stroke="#f97316" fill="url(#histGradCatE)" strokeWidth={1.5} fillOpacity={0.4} name="Class E" />
              <Area type="monotone" dataKey="D" stackId="1" stroke="#fbbf24" fill="url(#histGradCatD)" strokeWidth={1.5} fillOpacity={0.4} name="Class D" />
              <Area type="monotone" dataKey="C" stackId="1" stroke="#34d399" fill="url(#histGradCatC)" strokeWidth={1.5} fillOpacity={0.4} name="Class C" />
              <Area type="monotone" dataKey="B" stackId="1" stroke="#60a5fa" fill="url(#histGradCatB)" strokeWidth={1.5} fillOpacity={0.4} name="Class B" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Shift History Table */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
        <h3 className="text-sm font-medium text-slate-300 mb-4 flex items-center gap-2"><Clock size={16} /> Shift History</h3>
        {filtered.length === 0 ? (
          <p className="text-slate-500 text-sm text-center py-8">No shifts found</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-400 text-xs border-b border-slate-700/50">
                  <th className="text-left p-2 w-8"></th>
                  <th className="text-left p-2">Date</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-left p-2">Operators</th>
                  <th className="text-left p-2">Duration</th>
                  <th className="text-left p-2">Aircraft</th>
                  <th className="text-left p-2">Violations</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(s => {
                  const start = toJsDate(s.startTime)
                  const end = toJsDate(s.endTime)
                  const dur = start && end ? end.getTime() - start.getTime() : 0
                  const assigned = s.summary?.assigned ?? (s.events || []).filter(e => e.type === 'assign').length
                  const viol = s.summary?.violations ?? (s.events || []).filter(e => e.type === 'violation').length
                  const isExpanded = expandedId === s.id
                  const events = s.events || []
                  return (
                    <Fragment key={s.id}>
                      <tr className="border-b border-slate-800/50 hover:bg-slate-800/50 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : s.id)}>
                        <td className="p-2 text-slate-500">{isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</td>
                        <td className="p-2 text-white">{start ? start.toLocaleDateString() : '—'}</td>
                        <td className="p-2 text-slate-300">{s.type === 'night' ? '🌙 Night' : '☀️ Day'}</td>
                        <td className="p-2 text-slate-300">{(s.operators || []).join(', ') || '—'}</td>
                        <td className="p-2 text-slate-300 font-mono">{formatDuration(dur)}</td>
                        <td className="p-2 text-white font-semibold">{assigned}</td>
                        <td className="p-2 font-semibold" style={{ color: viol > 0 ? '#f97316' : '#94a3b8' }}>{viol}</td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={7} className="p-0">
                            <div className="bg-slate-800/30 p-4 border-b border-slate-700/50">
                              {events.length === 0 ? (
                                <p className="text-slate-500 text-xs text-center py-2">No detailed event log available</p>
                              ) : (
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="text-slate-500">
                                      <th className="text-left p-1">Time</th>
                                      <th className="text-left p-1">Type</th>
                                      <th className="text-left p-1">Stand ID</th>
                                      <th className="text-left p-1">Flight</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {events.map((e, i) => (
                                      <tr key={i} className="border-t border-slate-700/30">
                                        <td className="p-1 text-slate-400">{formatTime(e.time)}</td>
                                        <td className="p-1">
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold capitalize" style={{ background: (EVENT_COLORS[e.type] || '#64748b') + '22', color: EVENT_COLORS[e.type] || '#94a3b8' }}>
                                            {e.type}
                                          </span>
                                        </td>
                                        <td className="p-1 text-slate-300">{e.detail?.standId || e.standId || '—'}</td>
                                        <td className="p-1 text-slate-300">{e.detail?.flight?.callsign || e.detail?.flight?.airline || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Shared Components ───────────────────────────────────────────────────────

function SummaryCard({ label, value, color, small }) {
  return (
    <div className="rounded-xl border border-slate-700/50 bg-slate-900 p-4">
      <p className="text-slate-500 text-xs mb-1">{label}</p>
      <p className={`font-bold ${small ? 'text-lg' : 'text-2xl'}`} style={{ color }}>{value}</p>
    </div>
  )
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function Analytics() {
  const [tab, setTab] = useState('live')

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <BarChart3 size={24} className="text-sky-400" />
        <h2 className="text-xl font-semibold text-white">Analytics</h2>
      </div>

      {/* Tab Bar */}
      <div className="flex gap-6 mb-6 border-b border-slate-700/50">
        {['live', 'history'].map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`pb-2 text-sm font-medium capitalize transition-colors ${tab === t ? 'text-sky-400 border-b-2 border-sky-400' : 'text-slate-400 hover:text-slate-200'}`}
          >{t === 'live' ? 'Live' : 'History'}</button>
        ))}
      </div>

      {tab === 'live' ? <LiveTab /> : <HistoryTab />}
    </div>
  )
}
