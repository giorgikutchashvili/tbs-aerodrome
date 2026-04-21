import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  Database as DatabaseIcon, Plus, Edit3, Trash2, Search, ChevronDown, ChevronUp,
  Download, Loader2, X, AlertTriangle, CheckCircle2, Plane, Clock, Users,
  Upload, RefreshCw, Filter, Calendar, BarChart3, Copy, Eye, MapPin, Link2, Save,
} from 'lucide-react'
import ConstraintsTab from './database/ConstraintsTab'
import { Link } from 'react-router-dom'
import { seedDatabase } from '../firebase/seed'
import { db } from '../firebase/config'
import {
  collection, getDocs, addDoc, updateDoc, deleteDoc, doc, setDoc, serverTimestamp,
  onSnapshot, query, where, orderBy
} from 'firebase/firestore'
import {
  onSimulationsSnapshot, deleteSimulation, duplicateSimulation,
  batchUpdateStandsConfig, renameSimulation,
} from '../firebase/firestore'
import { STANDS_CONFIG } from '../data/standsConfig'
import PasswordModal from '../components/PasswordModal'

// ─── Toast System ───────────────────────────────────────────────────────────
function ToastContainer({ toasts, removeToast }) {
  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2">
      {toasts.map(t => (
        <div
          key={t.id}
          className={`flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg border ${
            t.type === 'success'
              ? 'bg-green-500/10 border-green-500/30 text-green-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {t.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          {t.message}
          <button onClick={() => removeToast(t.id)} className="ml-2 cursor-pointer"><X size={14} /></button>
        </div>
      ))}
    </div>
  )
}

function useToasts() {
  const [toasts, setToasts] = useState([])
  const idRef = useRef(0)
  const addToast = useCallback((message, type = 'success') => {
    const id = ++idRef.current
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000)
  }, [])
  const removeToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])
  return { toasts, addToast, removeToast }
}

// ─── Modal ──────────────────────────────────────────────────────────────────
function Modal({ open, onClose, title, children }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative bg-slate-900 border border-slate-700/50 rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-white">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ─── Confirm Dialog ─────────────────────────────────────────────────────────
function ConfirmDialog({ open, onClose, onConfirm, message }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative bg-slate-900 border border-slate-700/50 rounded-xl p-6 w-full max-w-sm shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 text-amber-400 mb-4">
          <AlertTriangle size={20} />
          <span className="font-semibold">Confirm Delete</span>
        </div>
        <p className="text-slate-300 text-sm mb-6">{message || 'Are you sure? This action cannot be undone.'}</p>
        <div className="flex gap-3 justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-slate-300 cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-red-600 hover:bg-red-500 text-white cursor-pointer transition-colors"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Input helper ───────────────────────────────────────────────────────────
function FormInput({ label, value, onChange, type = 'text', placeholder = '' }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-300 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-slate-800 border border-slate-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
      />
    </div>
  )
}

// ─── Loading Skeleton ───────────────────────────────────────────────────────
function TableSkeleton({ rows = 5, cols = 5 }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-4 animate-pulse">
          {Array.from({ length: cols }).map((_, j) => (
            <div key={j} className="h-8 bg-slate-800 rounded flex-1" />
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Class color helper ─────────────────────────────────────────────────────
const classColors = {
  B: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  C: 'bg-green-500/20 text-green-400 border-green-500/30',
  D: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  E: 'bg-red-500/20 text-red-400 border-red-500/30',
  F: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
}

const statusColors = {
  free: 'bg-green-500/20 text-green-400',
  occupied: 'bg-sky-500/20 text-sky-400',
  scheduled: 'bg-amber-500/20 text-amber-400',
  blocked: 'bg-red-500/20 text-red-400',
  violation: 'bg-purple-500/20 text-purple-400',
}

// ═════════════════════════════════════════════════════════════════════════════
// TAB 1 — Airlines & Flights
// ═════════════════════════════════════════════════════════════════════════════
function AirlinesFlightsTab({ addToast }) {
  const [airlines, setAirlines] = useState([])
  const [flights, setFlights] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editAirline, setEditAirline] = useState(null)
  const [form, setForm] = useState({ name: '', code: '', country: '' })
  const [flightModalOpen, setFlightModalOpen] = useState(false)
  const [editFlight, setEditFlight] = useState(null)
  const [flightForm, setFlightForm] = useState({ flightNo: '', route: '', arrival: '', departure: '' })
  const [flightAirlineCode, setFlightAirlineCode] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [saving, setSaving] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [airSnap, fltSnap] = await Promise.all([
        getDocs(collection(db, 'airlines')),
        getDocs(collection(db, 'flights')),
      ])
      setAirlines(airSnap.docs.map(d => ({ id: d.id, ...d.data() })))
      setFlights(fltSnap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch (err) {
      addToast('Failed to load airlines: ' + err.message, 'error')
    }
    setLoading(false)
  }, [addToast])

  useEffect(() => { loadData() }, [loadData])

  const filtered = airlines.filter(a => {
    const s = search.toLowerCase()
    return !s || (a.name || '').toLowerCase().includes(s) || (a.code || '').toLowerCase().includes(s) || (a.country || '').toLowerCase().includes(s)
  })

  const getFlightsForAirline = (code) => {
    return flights.filter(f => (f.flightNo || '').startsWith(code))
  }

  const openAddAirline = () => {
    setEditAirline(null)
    setForm({ name: '', code: '', country: '' })
    setModalOpen(true)
  }

  const openEditAirline = (a) => {
    setEditAirline(a)
    setForm({ name: a.name || '', code: a.code || '', country: a.country || '' })
    setModalOpen(true)
  }

  const saveAirline = async () => {
    if (!form.name || !form.code) { addToast('Name and IATA Code are required', 'error'); return }
    setSaving(true)
    try {
      if (editAirline) {
        await updateDoc(doc(db, 'airlines', editAirline.id), form)
        addToast('Airline updated')
      } else {
        await addDoc(collection(db, 'airlines'), form)
        addToast('Airline added')
      }
      setModalOpen(false)
      await loadData()
    } catch (err) {
      addToast('Save failed: ' + err.message, 'error')
    }
    setSaving(false)
  }

  const deleteAirline = async (a) => {
    try {
      await deleteDoc(doc(db, 'airlines', a.id))
      addToast('Airline deleted')
      await loadData()
    } catch (err) {
      addToast('Delete failed: ' + err.message, 'error')
    }
    setConfirmDelete(null)
  }

  const openAddFlight = (airlineCode) => {
    setFlightAirlineCode(airlineCode)
    setEditFlight(null)
    setFlightForm({ flightNo: airlineCode, route: '', arrival: '', departure: '' })
    setFlightModalOpen(true)
  }

  const openEditFlight = (f) => {
    setEditFlight(f)
    setFlightForm({
      flightNo: f.flightNo || '',
      route: f.route || f.origin && f.destination ? `${f.origin}-${f.destination}` : '',
      arrival: f.arrival || '',
      departure: f.departure || '',
    })
    setFlightModalOpen(true)
  }

  const saveFlight = async () => {
    if (!flightForm.flightNo) { addToast('Flight No is required', 'error'); return }
    setSaving(true)
    try {
      const data = { ...flightForm }
      if (editFlight) {
        await updateDoc(doc(db, 'flights', editFlight.id), data)
        addToast('Flight updated')
      } else {
        await addDoc(collection(db, 'flights'), data)
        addToast('Flight added')
      }
      setFlightModalOpen(false)
      await loadData()
    } catch (err) {
      addToast('Save failed: ' + err.message, 'error')
    }
    setSaving(false)
  }

  const deleteFlight = async (f) => {
    try {
      await deleteDoc(doc(db, 'flights', f.id))
      addToast('Flight deleted')
      await loadData()
    } catch (err) {
      addToast('Delete failed: ' + err.message, 'error')
    }
    setConfirmDelete(null)
  }

  if (loading) return <TableSkeleton rows={8} cols={5} />

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="relative flex-1 max-w-xs">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search airlines..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 text-white rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <button
          onClick={openAddAirline}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer transition-colors"
        >
          <Plus size={16} /> Add Airline
        </button>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500">No airlines found</div>
      ) : (
        <div className="bg-slate-800/50 rounded-lg border border-slate-700/50 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-400 text-xs uppercase border-b border-slate-700/50">
                <th className="px-4 py-3 text-left w-8"></th>
                <th className="px-4 py-3 text-left">Airline Name</th>
                <th className="px-4 py-3 text-left">IATA Code</th>
                <th className="px-4 py-3 text-left">Country</th>
                <th className="px-4 py-3 text-left">Flights</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const airFlights = getFlightsForAirline(a.code)
                const isExpanded = expanded === a.id
                return (
                  <Fragment key={a.id}>
                    <tr className="border-b border-slate-700/30 hover:bg-slate-800 transition-colors">
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setExpanded(isExpanded ? null : a.id)}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-white font-medium">{a.name}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded text-xs font-mono bg-sky-500/20 text-sky-400">{a.code}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{a.country}</td>
                      <td className="px-4 py-3 text-slate-300">{airFlights.length}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => openEditAirline(a)} className="text-slate-400 hover:text-sky-400 cursor-pointer"><Edit3 size={15} /></button>
                          <button onClick={() => setConfirmDelete({ type: 'airline', item: a })} className="text-slate-400 hover:text-red-400 cursor-pointer"><Trash2 size={15} /></button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={a.id + '-expanded'}>
                        <td colSpan={6} className="px-6 py-4 bg-slate-900/50">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs text-slate-400 uppercase font-semibold">Flights for {a.code}</span>
                            <button
                              onClick={() => openAddFlight(a.code)}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer transition-colors"
                            >
                              <Plus size={14} /> Add Flight
                            </button>
                          </div>
                          {airFlights.length === 0 ? (
                            <div className="text-slate-500 text-xs py-2">No flights for this airline</div>
                          ) : (
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-slate-500 uppercase">
                                  <th className="px-3 py-2 text-left">Flight No</th>
                                  <th className="px-3 py-2 text-left">Route</th>
                                  <th className="px-3 py-2 text-left">Arrival</th>
                                  <th className="px-3 py-2 text-left">Departure</th>
                                  <th className="px-3 py-2 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody>
                                {airFlights.map(f => (
                                  <tr key={f.id} className="border-t border-slate-700/30 hover:bg-slate-800/50">
                                    <td className="px-3 py-2 text-white font-mono">{f.flightNo}</td>
                                    <td className="px-3 py-2 text-slate-300">{f.route || (f.origin && f.destination ? `${f.origin} → ${f.destination}` : '-')}</td>
                                    <td className="px-3 py-2 text-slate-300">{f.arrival || '-'}</td>
                                    <td className="px-3 py-2 text-slate-300">{f.departure || '-'}</td>
                                    <td className="px-3 py-2 text-right">
                                      <div className="flex items-center justify-end gap-2">
                                        <button onClick={() => openEditFlight(f)} className="text-slate-400 hover:text-sky-400 cursor-pointer"><Edit3 size={13} /></button>
                                        <button onClick={() => setConfirmDelete({ type: 'flight', item: f })} className="text-slate-400 hover:text-red-400 cursor-pointer"><Trash2 size={13} /></button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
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

      {/* Airline Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editAirline ? 'Edit Airline' : 'Add Airline'}>
        <div className="space-y-4">
          <FormInput label="Airline Name" value={form.name} onChange={v => setForm(p => ({ ...p, name: v }))} placeholder="Turkish Airlines" />
          <FormInput label="IATA Code" value={form.code} onChange={v => setForm(p => ({ ...p, code: v.toUpperCase() }))} placeholder="TK" />
          <FormInput label="Country" value={form.country} onChange={v => setForm(p => ({ ...p, country: v }))} placeholder="Turkey" />
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-slate-300 cursor-pointer transition-colors">Cancel</button>
            <button
              onClick={saveAirline}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer transition-colors disabled:opacity-50"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {editAirline ? 'Update' : 'Add'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Flight Modal */}
      <Modal open={flightModalOpen} onClose={() => setFlightModalOpen(false)} title={editFlight ? 'Edit Flight' : 'Add Flight'}>
        <div className="space-y-4">
          <FormInput label="Flight No" value={flightForm.flightNo} onChange={v => setFlightForm(p => ({ ...p, flightNo: v.toUpperCase() }))} placeholder="TK123" />
          <FormInput label="Route" value={flightForm.route} onChange={v => setFlightForm(p => ({ ...p, route: v }))} placeholder="IST-TBS" />
          <FormInput label="Arrival" type="time" value={flightForm.arrival} onChange={v => setFlightForm(p => ({ ...p, arrival: v }))} />
          <FormInput label="Departure" type="time" value={flightForm.departure} onChange={v => setFlightForm(p => ({ ...p, departure: v }))} />
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => setFlightModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-slate-300 cursor-pointer transition-colors">Cancel</button>
            <button
              onClick={saveFlight}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer transition-colors disabled:opacity-50"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {editFlight ? 'Update' : 'Add'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete */}
      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (confirmDelete?.type === 'airline') deleteAirline(confirmDelete.item)
          else if (confirmDelete?.type === 'flight') deleteFlight(confirmDelete.item)
        }}
        message={confirmDelete ? `Are you sure you want to delete ${confirmDelete.type === 'airline' ? confirmDelete.item.name : confirmDelete.item.flightNo}? This cannot be undone.` : ''}
      />
    </div>
  )
}

// We need Fragment
import { Fragment } from 'react'

// ═════════════════════════════════════════════════════════════════════════════
// TAB 2 — Aircraft Types
// ═════════════════════════════════════════════════════════════════════════════
function AircraftTypesTab({ addToast }) {
  const [types, setTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [classFilter, setClassFilter] = useState(new Set())
  const [page, setPage] = useState(0)
  const [modalOpen, setModalOpen] = useState(false)
  const [editType, setEditType] = useState(null)
  const [form, setForm] = useState({ iataCode: '', icaoCode: '', description: '', category: '', class: '', wingspan: '', length: '' })
  const [saving, setSaving] = useState(false)
  const PER_PAGE = 50

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'aircraftTypes'))
      setTypes(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch (err) {
      addToast('Failed to load aircraft types: ' + err.message, 'error')
    }
    setLoading(false)
  }, [addToast])

  useEffect(() => { loadData() }, [loadData])

  const filtered = types.filter(t => {
    if (classFilter.size > 0) {
      const cls = (t.class || t.category || '').toString().toUpperCase()
      if (!classFilter.has(cls)) return false
    }
    if (!search) return true
    const s = search.toLowerCase()
    return Object.values(t).some(v => (v || '').toString().toLowerCase().includes(s))
  })

  const totalPages = Math.ceil(filtered.length / PER_PAGE)
  const paginated = filtered.slice(page * PER_PAGE, (page + 1) * PER_PAGE)

  const toggleClass = (c) => {
    setClassFilter(prev => {
      const next = new Set(prev)
      if (next.has(c)) next.delete(c)
      else next.add(c)
      return next
    })
    setPage(0)
  }

  const openAdd = () => {
    setEditType(null)
    setForm({ iataCode: '', icaoCode: '', description: '', category: '', class: '', wingspan: '', length: '' })
    setModalOpen(true)
  }

  const openEdit = (t) => {
    setEditType(t)
    setForm({
      iataCode: t.iataCode || t.iata || '',
      icaoCode: t.icaoCode || t.icao || '',
      description: t.description || t.name || '',
      category: t.category || '',
      class: t.class || t.category || '',
      wingspan: t.wingspan || '',
      length: t.length || '',
    })
    setModalOpen(true)
  }

  const save = async () => {
    if (!form.icaoCode) { addToast('ICAO Code is required', 'error'); return }
    setSaving(true)
    try {
      const data = {
        iataCode: form.iataCode,
        icaoCode: form.icaoCode,
        description: form.description,
        category: form.category,
        class: form.class,
        wingspan: form.wingspan ? Number(form.wingspan) : null,
        length: form.length ? Number(form.length) : null,
      }
      if (editType) {
        await updateDoc(doc(db, 'aircraftTypes', editType.id), data)
        addToast('Aircraft type updated')
      } else {
        await addDoc(collection(db, 'aircraftTypes'), data)
        addToast('Aircraft type added')
      }
      setModalOpen(false)
      await loadData()
    } catch (err) {
      addToast('Save failed: ' + err.message, 'error')
    }
    setSaving(false)
  }

  if (loading) return <TableSkeleton rows={10} cols={7} />

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search aircraft types..."
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0) }}
            className="w-full bg-slate-800 border border-slate-700 text-white rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-slate-400 mr-2"><Filter size={14} className="inline" /> Class:</span>
          {['B', 'C', 'D', 'E', 'F'].map(c => (
            <button
              key={c}
              onClick={() => toggleClass(c)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors border ${
                classFilter.has(c)
                  ? classColors[c] + ' border-current'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer transition-colors"
        >
          <Plus size={16} /> Add Aircraft Type
        </button>
      </div>

      {/* Count */}
      <div className="text-xs text-slate-400 mb-3">Showing {paginated.length} of {types.length} types</div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500">No aircraft types found</div>
      ) : (
        <div className="bg-slate-800/50 rounded-lg border border-slate-700/50 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-400 text-xs uppercase border-b border-slate-700/50">
                <th className="px-4 py-3 text-left">IATA</th>
                <th className="px-4 py-3 text-left">ICAO</th>
                <th className="px-4 py-3 text-left">Description</th>
                <th className="px-4 py-3 text-left">Category</th>
                <th className="px-4 py-3 text-left">Class</th>
                <th className="px-4 py-3 text-left">Wingspan (m)</th>
                <th className="px-4 py-3 text-left">Length (m)</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginated.map(t => {
                const cls = (t.class || t.category || '').toString().toUpperCase()
                return (
                  <tr key={t.id} className="border-b border-slate-700/30 hover:bg-slate-800 transition-colors">
                    <td className="px-4 py-3 font-mono text-slate-300">{t.iataCode || t.iata || '-'}</td>
                    <td className="px-4 py-3 font-mono text-white">{t.icaoCode || t.icao || '-'}</td>
                    <td className="px-4 py-3 text-slate-300">{t.description || t.name || '-'}</td>
                    <td className="px-4 py-3 text-slate-300">{t.category || '-'}</td>
                    <td className="px-4 py-3">
                      {cls && classColors[cls] ? (
                        <span className={`px-2 py-0.5 rounded text-xs font-semibold ${classColors[cls]}`}>{cls}</span>
                      ) : (
                        <span className="text-slate-500">{cls || '-'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{t.wingspan || '-'}</td>
                    <td className="px-4 py-3 text-slate-300">{t.length || '-'}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => openEdit(t)} className="text-slate-400 hover:text-sky-400 cursor-pointer"><Edit3 size={15} /></button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Previous
          </button>
          <span className="text-xs text-slate-400">Page {page + 1} of {totalPages}</span>
          <button
            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next
          </button>
        </div>
      )}

      {/* Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editType ? 'Edit Aircraft Type' : 'Add Aircraft Type'}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="IATA Code" value={form.iataCode} onChange={v => setForm(p => ({ ...p, iataCode: v.toUpperCase() }))} placeholder="738" />
            <FormInput label="ICAO Code" value={form.icaoCode} onChange={v => setForm(p => ({ ...p, icaoCode: v.toUpperCase() }))} placeholder="B738" />
          </div>
          <FormInput label="Description" value={form.description} onChange={v => setForm(p => ({ ...p, description: v }))} placeholder="Boeing 737-800" />
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Category" value={form.category} onChange={v => setForm(p => ({ ...p, category: v }))} placeholder="Narrow-body" />
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">Class</label>
              <div className="flex gap-1">
                {['B', 'C', 'D', 'E', 'F'].map(c => (
                  <button
                    key={c}
                    onClick={() => setForm(p => ({ ...p, class: c }))}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors border ${
                      form.class === c ? classColors[c] + ' border-current' : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Wingspan (m)" type="number" value={form.wingspan} onChange={v => setForm(p => ({ ...p, wingspan: v }))} placeholder="35.8" />
            <FormInput label="Length (m)" type="number" value={form.length} onChange={v => setForm(p => ({ ...p, length: v }))} placeholder="39.5" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-slate-300 cursor-pointer transition-colors">Cancel</button>
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer transition-colors disabled:opacity-50"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {editType ? 'Update' : 'Add'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// TAB 3 — Stands
// ═════════════════════════════════════════════════════════════════════════════
function StandsTab({ addToast }) {
  const [stands, setStands] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const [cfgPwOpen, setCfgPwOpen] = useState(false)
  const [cfgBusy, setCfgBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editId, setEditId] = useState(null)
  const [editDraft, setEditDraft] = useState(null)
  const [deleteSid, setDeleteSid] = useState(null)   // stand about to be deleted
  const [deletePwOpen, setDeletePwOpen] = useState(false)

  const startEdit = (s) => {
    setEditId(s.id)
    setEditDraft({
      apron: s.apron || '',
      categories: Array.isArray(s.categories) ? [...s.categories] : (s.category ? [s.category] : []),
      hasPBB: !!s.hasPBB,
    })
  }
  const cancelEdit = () => { setEditId(null); setEditDraft(null) }
  const saveEdit = async () => {
    if (!editId || !editDraft) return
    try {
      await updateDoc(doc(db, 'stands', editId), {
        apron: editDraft.apron || '',
        categories: editDraft.categories,
        category: editDraft.categories[0] || 'C',
        hasPBB: !!editDraft.hasPBB,
      })
      addToast(`Stand ${editId} updated`, 'success')
      cancelEdit()
    } catch (e) { addToast('Update failed: ' + e.message, 'error') }
  }

  const runDelete = async () => {
    if (!deleteSid) return
    const id = deleteSid.id
    setDeletePwOpen(false)
    setDeleteSid(null)
    try {
      await deleteDoc(doc(db, 'stands', id))
      addToast(`Stand ${id} deleted`, 'success')
    } catch (e) { addToast('Delete failed: ' + e.message, 'error') }
  }

  const runConfigUpdate = async () => {
    setCfgPwOpen(false)
    setCfgBusy(true)
    try {
      const { updated, skipped } = await batchUpdateStandsConfig(STANDS_CONFIG)
      addToast(`Stands config updated (${updated} updated, ${skipped} skipped)`, 'success')
    } catch (e) {
      addToast('Config update failed: ' + e.message, 'error')
    } finally {
      setCfgBusy(false)
    }
  }

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'stands'),
      (snap) => {
        setStands(snap.docs.map(d => ({ id: d.id, ...d.data() })))
        setLoading(false)
      },
      (err) => {
        addToast('Failed to load stands: ' + err.message, 'error')
        setLoading(false)
      }
    )
    return unsub
  }, [addToast])

  const filtered = stands.filter(s => {
    if (statusFilter && (s.status || 'free').toLowerCase() !== statusFilter) return false
    if (!search) return true
    const q = search.toLowerCase()
    return (s.id || '').toLowerCase().includes(q) ||
      (s.apron || '').toString().toLowerCase().includes(q) ||
      (s.status || '').toLowerCase().includes(q)
  })

  const counts = {
    total: stands.length,
    free: stands.filter(s => (s.status || 'free').toLowerCase() === 'free').length,
    occupied: stands.filter(s => (s.status || '').toLowerCase() === 'occupied').length,
    scheduled: stands.filter(s => (s.status || '').toLowerCase() === 'scheduled').length,
    blocked: stands.filter(s => (s.status || '').toLowerCase() === 'blocked').length,
    violation: stands.filter(s => (s.status || '').toLowerCase() === 'violation').length,
  }

  if (loading) return <TableSkeleton rows={10} cols={6} />

  const statuses = ['free', 'occupied', 'scheduled', 'blocked', 'violation']

  return (
    <div>
      {/* Admin actions */}
      <div className="flex items-center justify-end mb-3 gap-2">
        <button
          onClick={() => setAddOpen(v => !v)}
          className="flex items-center gap-2 px-3 py-1.5 rounded bg-green-500/20 hover:bg-green-500/30 text-green-300 text-xs font-medium cursor-pointer border border-green-500/30"
        >
          <Plus size={12} />
          {addOpen ? 'Close' : 'Add Stand'}
        </button>
        <button
          onClick={() => setCfgPwOpen(true)}
          disabled={cfgBusy}
          className="flex items-center gap-2 px-3 py-1.5 rounded bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 text-xs font-medium cursor-pointer border border-blue-500/30 disabled:opacity-50"
        >
          <RefreshCw size={12} className={cfgBusy ? 'animate-spin' : ''} />
          {cfgBusy ? 'Updating…' : 'Update Stands Config'}
        </button>
      </div>

      {addOpen && (
        <AddStandForm
          existingIds={stands.map(s => s.id)}
          onCancel={() => setAddOpen(false)}
          onSaved={(id) => { setAddOpen(false); addToast(`Stand ${id} added`, 'success') }}
          onError={(msg) => addToast(msg, 'error')}
        />
      )}

      {/* Counts */}
      <div className="text-sm text-slate-300 mb-4">
        <span className="text-white font-semibold">{counts.total}</span> stands
        <span className="text-slate-500 mx-2">—</span>
        <span className="text-green-400">{counts.free} Free</span>
        <span className="text-slate-600 mx-1">·</span>
        <span className="text-sky-400">{counts.occupied} Occupied</span>
        <span className="text-slate-600 mx-1">·</span>
        <span className="text-amber-400">{counts.scheduled} Scheduled</span>
        <span className="text-slate-600 mx-1">·</span>
        <span className="text-red-400">{counts.blocked} Blocked</span>
        <span className="text-slate-600 mx-1">·</span>
        <span className="text-purple-400">{counts.violation} Violation</span>
      </div>

      {/* Filters */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search stands..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 text-white rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setStatusFilter(null)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors border ${
              statusFilter === null ? 'bg-slate-700 text-white border-slate-600' : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
            }`}
          >
            All
          </button>
          {statuses.map(st => (
            <button
              key={st}
              onClick={() => setStatusFilter(statusFilter === st ? null : st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors border capitalize ${
                statusFilter === st
                  ? statusColors[st] + ' border-current'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500">No stands found</div>
      ) : (
        <div className="bg-slate-800/50 rounded-lg border border-slate-700/50 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-400 text-xs uppercase border-b border-slate-700/50">
                <th className="px-4 py-3 text-left w-8"></th>
                <th className="px-4 py-3 text-left">Stand ID</th>
                <th className="px-4 py-3 text-left">Apron</th>
                <th className="px-4 py-3 text-left">Categories</th>
                <th className="px-4 py-3 text-left">PBB</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Current Flight</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(s => {
                const status = (s.status || 'free').toLowerCase()
                const isExpanded = expanded === s.id
                const cats = Array.isArray(s.categories) ? s.categories : (s.categories ? [s.categories] : [])
                return (
                  <Fragment key={s.id}>
                    <tr className="border-b border-slate-700/30 hover:bg-slate-800 transition-colors">
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setExpanded(isExpanded ? null : s.id)}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-white font-semibold font-mono">{s.id}</td>
                      {editId === s.id ? (
                        <>
                          <td className="px-4 py-3">
                            <select value={editDraft.apron} onChange={e => setEditDraft({...editDraft, apron: e.target.value})}
                                    className="bg-slate-800 border border-slate-700 text-white rounded px-2 py-1 text-xs outline-none">
                              <option value="">—</option>
                              <option value="1">1</option>
                              <option value="3">3</option>
                              <option value="4">4</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1 flex-wrap">
                              {['B','C','D','E','F'].map(c => {
                                const on = editDraft.categories.includes(c)
                                return (
                                  <button key={c} onClick={() => {
                                    const next = on ? editDraft.categories.filter(x => x !== c) : [...editDraft.categories, c]
                                    setEditDraft({...editDraft, categories: next})
                                  }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                      on ? (classColors[c] || 'bg-sky-500/20 text-sky-300') : 'bg-slate-800 text-slate-500 border border-slate-700'
                                    }`}>{c}</button>
                                )
                              })}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input type="checkbox" checked={editDraft.hasPBB}
                                     onChange={e => setEditDraft({...editDraft, hasPBB: e.target.checked})}
                                     className="accent-sky-500" />
                              <span className="text-[10px] text-slate-300">PBB</span>
                            </label>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3 text-slate-300">{s.apron || '-'}</td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1 flex-wrap">
                              {cats.map(c => {
                                const cc = c.toString().toUpperCase()
                                return (
                                  <span key={c} className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${classColors[cc] || 'bg-slate-700 text-slate-300'}`}>{cc}</span>
                                )
                              })}
                              {cats.length === 0 && <span className="text-slate-500">-</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {s.hasPBB ? <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-500/20 text-sky-400">PBB</span> : <span className="text-slate-500">-</span>}
                          </td>
                        </>
                      )}
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium capitalize ${statusColors[status] || 'bg-slate-700 text-slate-300'}`}>
                          {status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300 font-mono text-xs">
                        {s.flight?.flightNo || s.currentFlight || '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {editId === s.id ? (
                            <>
                              <button onClick={saveEdit} title="Save"
                                      className="p-1.5 rounded bg-green-500/20 hover:bg-green-500/30 text-green-300 cursor-pointer">
                                <Save size={12} />
                              </button>
                              <button onClick={cancelEdit} title="Cancel"
                                      className="p-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 cursor-pointer">
                                <X size={12} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => startEdit(s)} title="Edit"
                                      className="p-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 cursor-pointer">
                                <Edit3 size={12} />
                              </button>
                              <button onClick={() => setDeleteSid(s)} title="Delete"
                                      className="p-1.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-400 cursor-pointer">
                                <Trash2 size={12} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={s.id + '-exp'}>
                        <td colSpan={8} className="px-6 py-4 bg-slate-900/50">
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                            <div>
                              <span className="text-slate-500">Position X</span>
                              <div className="text-white font-mono">{s.x ?? '-'}</div>
                            </div>
                            <div>
                              <span className="text-slate-500">Position Y</span>
                              <div className="text-white font-mono">{s.y ?? '-'}</div>
                            </div>
                            <div>
                              <span className="text-slate-500">Has PBB</span>
                              <div className="text-white">{s.hasPBB ? 'Yes' : 'No'}</div>
                            </div>
                            <div>
                              <span className="text-slate-500">Status</span>
                              <div className={`capitalize ${statusColors[(s.status || 'free').toLowerCase()]?.split(' ').pop() || 'text-slate-300'}`}>{s.status || 'free'}</div>
                            </div>
                            {s.flight && (
                              <>
                                <div>
                                  <span className="text-slate-500">Flight No</span>
                                  <div className="text-white font-mono">{s.flight.flightNo || '-'}</div>
                                </div>
                                <div>
                                  <span className="text-slate-500">Airline</span>
                                  <div className="text-white">{s.flight.airline || '-'}</div>
                                </div>
                                <div>
                                  <span className="text-slate-500">Aircraft Type</span>
                                  <div className="text-white font-mono">{s.flight.aircraftType || '-'}</div>
                                </div>
                                <div>
                                  <span className="text-slate-500">Route</span>
                                  <div className="text-white">{s.flight.origin || '-'} → {s.flight.destination || '-'}</div>
                                </div>
                              </>
                            )}
                          </div>
                          <div className="mt-3 text-[10px] text-slate-600">Editing is done from the map view</div>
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

      {cfgPwOpen && (
        <PasswordModal
          mode="unlock"
          onSubmit={runConfigUpdate}
          onCancel={() => setCfgPwOpen(false)}
        />
      )}

      {/* Delete confirmation */}
      {deleteSid && !deletePwOpen && (
        <ConfirmDialog
          open={true}
          onClose={() => setDeleteSid(null)}
          onConfirm={() => setDeletePwOpen(true)}
          message={`This will permanently delete Stand ${deleteSid.id} and all its assignment history. Continue?`}
        />
      )}
      {deletePwOpen && (
        <PasswordModal
          mode="unlock"
          onSubmit={runDelete}
          onCancel={() => { setDeletePwOpen(false); setDeleteSid(null) }}
        />
      )}
    </div>
  )
}

function AddStandForm({ existingIds, onCancel, onSaved, onError }) {
  const [id, setId] = useState('')
  const [apron, setApron] = useState('')
  const [categories, setCategories] = useState(['C'])
  const [hasPBB, setHasPBB] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggleCat = (c) => {
    setCategories(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c])
  }

  const submit = async (e) => {
    e.preventDefault()
    const sid = id.trim()
    if (!sid) return onError?.('Stand ID is required')
    if (existingIds.includes(sid)) return onError?.(`Stand ${sid} already exists`)
    if (categories.length === 0) return onError?.('Pick at least one category')
    setBusy(true)
    try {
      // Use setDoc with stand id as doc id so it matches existing runtime expectations
      await setDoc(doc(db, 'stands', sid), {
        id: sid,
        name: sid,
        apron: apron || '',
        categories,
        category: categories[0] || 'C',
        hasPBB: !!hasPBB,
        status: 'free',
        flight: null,
        assignments: [],
        x: 50, y: 50,
        createdAt: serverTimestamp(),
      })
      onSaved?.(sid)
    } catch (e) {
      onError?.('Failed to add stand: ' + e.message)
    } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit}
          className="mb-4 bg-slate-900/60 border border-slate-700/50 rounded-lg p-4">
      <div className="text-sm font-semibold text-white mb-3">Add New Stand</div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <div>
          <label className="text-xs text-slate-400">Stand ID</label>
          <input autoFocus value={id} onChange={e => setId(e.target.value)}
                 placeholder="e.g. 123"
                 className="w-full mt-1 bg-slate-800 border border-slate-700 text-white rounded px-3 py-2 text-sm outline-none focus:border-blue-500/60" />
        </div>
        <div>
          <label className="text-xs text-slate-400">Apron</label>
          <select value={apron} onChange={e => setApron(e.target.value)}
                  className="w-full mt-1 bg-slate-800 border border-slate-700 text-white rounded px-3 py-2 text-sm outline-none focus:border-blue-500/60">
            <option value="">—</option>
            <option value="1">1</option>
            <option value="3">3</option>
            <option value="4">4</option>
          </select>
        </div>
        <div>
          <label className="text-xs text-slate-400">Options</label>
          <label className="flex items-center gap-2 mt-2 cursor-pointer">
            <input type="checkbox" checked={hasPBB} onChange={e => setHasPBB(e.target.checked)}
                   className="accent-sky-500" />
            <span className="text-sm text-slate-200">Has PBB</span>
          </label>
        </div>
      </div>
      <div>
        <label className="text-xs text-slate-400">Categories</label>
        <div className="flex gap-1.5 mt-1">
          {['B','C','D','E','F'].map(c => {
            const on = categories.includes(c)
            return (
              <button key={c} type="button" onClick={() => toggleCat(c)}
                className={`px-3 py-1 rounded text-sm font-semibold cursor-pointer transition-colors ${
                  on ? 'bg-sky-500/25 text-sky-200 border border-sky-500/40'
                     : 'bg-slate-800 text-slate-500 border border-slate-700'
                }`}>{c}</button>
            )
          })}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <button type="button" onClick={onCancel}
                className="px-3 py-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 text-xs cursor-pointer">
          Cancel
        </button>
        <button type="submit" disabled={busy}
                className="px-4 py-1.5 rounded bg-green-500/25 hover:bg-green-500/35 text-green-200 text-xs font-semibold cursor-pointer border border-green-500/40 disabled:opacity-50">
          {busy ? 'Saving…' : 'Add Stand to Database'}
        </button>
      </div>
    </form>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// TAB 4 — Shift History
// ═════════════════════════════════════════════════════════════════════════════
function DailyHistoryTab({ addToast }) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [expanded, setExpanded] = useState(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'history'))
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      list.sort((a, b) => (b.date || b.id || '').localeCompare(a.date || a.id || ''))
      setEntries(list)
    } catch (err) {
      console.error('Failed to load history:', err)
      addToast('Failed to load history', 'error')
    }
    setLoading(false)
  }, [addToast])

  useEffect(() => { loadData() }, [loadData])

  const filtered = useMemo(() => {
    let list = [...entries]
    if (dateFrom) list = list.filter(e => (e.date || e.id) >= dateFrom)
    if (dateTo) list = list.filter(e => (e.date || e.id) <= dateTo)
    return list
  }, [entries, dateFrom, dateTo])

  const handleReset = () => { setDateFrom(''); setDateTo('') }

  const exportCSV = useCallback(() => {
    const header = 'Date,Event Time,Type,Stand ID,Flight,Airline,Aircraft,Class,Reason\n'
    const rows = []
    filtered.forEach(day => {
      ;(day.events || []).forEach(e => {
        const t = e.time ? new Date(e.time).toLocaleString() : ''
        rows.push(`"${day.date || day.id}","${t}","${e.type || ''}","${e.standId || ''}","${e.flight || ''}","${e.airline || ''}","${e.aircraft || ''}","${e.class || ''}","${e.reason || ''}"`)
      })
    })
    const blob = new Blob([header + rows.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'history.csv'; a.click()
    URL.revokeObjectURL(url)
  }, [filtered])

  const EVENT_COLORS = { assign: '#22c55e', remove: '#ef4444', block: '#6b7280', violation: '#f97316' }

  if (loading) return <TableSkeleton rows={6} cols={5} />

  return (
    <div>
      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-end mb-4">
        <div>
          <label className="text-xs text-slate-500 block mb-1">Date From</label>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500" />
        </div>
        <div>
          <label className="text-xs text-slate-500 block mb-1">Date To</label>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500" />
        </div>
        <button onClick={handleReset} className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-400 border border-slate-700/50 hover:bg-slate-700">Reset</button>
        <button onClick={exportCSV} className="px-3 py-1.5 rounded-lg text-xs bg-sky-500/20 text-sky-400 border border-sky-500/50 hover:bg-sky-500/30 flex items-center gap-1 ml-auto">
          <Download size={14} /> Export CSV
        </button>
      </div>

      {/* Days */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500 text-sm">No history yet. Stand changes will be logged automatically.</div>
      ) : (
        <div className="space-y-2">
          {filtered.map(day => {
            const isExpanded = expanded === day.id
            const events = day.events || []
            const assigns = events.filter(e => e.type === 'assign').length
            const removes = events.filter(e => e.type === 'remove').length
            const blocks = events.filter(e => e.type === 'block').length
            const viols = events.filter(e => e.type === 'violation').length
            const d = new Date(day.date || day.id)
            const weekday = !isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : ''

            return (
              <div key={day.id} className="rounded-lg border border-slate-700/50 bg-slate-800/40 overflow-hidden">
                <button onClick={() => setExpanded(isExpanded ? null : day.id)}
                  className="w-full flex items-center justify-between p-4 hover:bg-slate-800/70 transition-colors text-left">
                  <div className="flex items-center gap-3">
                    <Calendar size={18} className="text-sky-400" />
                    <div>
                      <div className="text-white font-semibold">{day.date || day.id}</div>
                      <div className="text-slate-500 text-xs">{weekday}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="text-green-400">✈ {assigns} assigned</span>
                    <span className="text-red-400">− {removes} removed</span>
                    {blocks > 0 && <span className="text-slate-400">🔒 {blocks} blocked</span>}
                    {viols > 0 && <span className="text-orange-400">⚠ {viols} violations</span>}
                    {isExpanded ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
                  </div>
                </button>
                {isExpanded && (
                  <div className="border-t border-slate-700/50 bg-slate-900/50 p-4">
                    {events.length === 0 ? (
                      <p className="text-slate-500 text-xs text-center py-2">No events recorded for this day</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-slate-500 border-b border-slate-700/50">
                              <th className="text-left p-2">Time</th>
                              <th className="text-left p-2">Type</th>
                              <th className="text-left p-2">Stand</th>
                              <th className="text-left p-2">Flight</th>
                              <th className="text-left p-2">Airline</th>
                              <th className="text-left p-2">Aircraft</th>
                              <th className="text-left p-2">Class</th>
                            </tr>
                          </thead>
                          <tbody>
                            {events.slice().reverse().map((e, i) => (
                              <tr key={i} className="border-b border-slate-800/50">
                                <td className="p-2 text-slate-400">{e.time ? new Date(e.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'}</td>
                                <td className="p-2">
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold capitalize" style={{ background: (EVENT_COLORS[e.type] || '#64748b') + '22', color: EVENT_COLORS[e.type] || '#94a3b8' }}>
                                    {e.type}
                                  </span>
                                </td>
                                <td className="p-2 text-white font-mono">{e.standId || '—'}</td>
                                <td className="p-2 text-slate-300">{e.flight || '—'}</td>
                                <td className="p-2 text-slate-400">{e.airline || '—'}</td>
                                <td className="p-2 text-slate-400">{e.aircraft || '—'}</td>
                                <td className="p-2 text-slate-400">{e.class || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// ═════════════════════════════════════════════════════════════════════════════
// Simulations tab
// ═════════════════════════════════════════════════════════════════════════════
function SimulationsTab({ addToast }) {
  const [sims, setSims] = useState([])
  const [loading, setLoading] = useState(true)
  const [confirmDel, setConfirmDel] = useState(null)
  const [renameId, setRenameId] = useState(null)
  const [renameVal, setRenameVal] = useState('')

  const startRename = (sim) => { setRenameId(sim.id); setRenameVal(sim.title) }
  const cancelRename = () => { setRenameId(null); setRenameVal('') }
  const saveRename = async () => {
    const id = renameId, val = renameVal.trim()
    if (!id || !val) { cancelRename(); return }
    try { await renameSimulation(id, val); addToast('Simulation renamed', 'success') }
    catch (e) { addToast('Rename failed', 'error') }
    cancelRename()
  }

  useEffect(() => {
    const unsub = onSimulationsSnapshot((list) => {
      setSims(list); setLoading(false)
    })
    return unsub
  }, [])

  const handleOpen = (sim, route) => {
    try {
      localStorage.setItem('tbs.simMode', 'simulation')
      localStorage.setItem('tbs.simId', sim.id)
      if (sim.dates?.[0]) localStorage.setItem('tbs.simDay', sim.dates[0])
    } catch { /* ignore */ }
    window.location.href = route
  }

  const handleDuplicate = async (sim) => {
    try {
      await duplicateSimulation(sim.id, `${sim.title} (copy)`)
      addToast('Simulation duplicated', 'success')
    } catch (e) { addToast('Duplicate failed', 'error') }
  }

  const handleDelete = async () => {
    if (!confirmDel) return
    const id = confirmDel.id
    setConfirmDel(null)
    try {
      await deleteSimulation(id)
      addToast('Simulation deleted', 'success')
    } catch (e) { addToast('Delete failed', 'error') }
  }

  const fmtDateShort = (ymd) => {
    if (!ymd) return ''
    const d = new Date(ymd + 'T00:00:00')
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
  }
  const fmtCreated = (ts) => {
    if (!ts?.seconds) return '—'
    const d = new Date(ts.seconds * 1000)
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Simulations</h2>
          <p className="text-xs text-slate-400 mt-1">
            Stored scenarios for capacity planning. Separate from live stands data.
          </p>
        </div>
        <div className="text-xs text-slate-500">
          {sims.length} simulation{sims.length !== 1 ? 's' : ''}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-400 text-sm p-8 justify-center">
          <Loader2 size={16} className="animate-spin" /> Loading...
        </div>
      ) : sims.length === 0 ? (
        <div className="bg-slate-900/50 border border-slate-700/40 rounded-lg p-12 text-center">
          <BarChart3 size={32} className="mx-auto text-slate-600 mb-3" />
          <div className="text-sm text-slate-400">No simulations yet</div>
          <div className="text-xs text-slate-500 mt-1">
            Create one from the Aerodrome Map page by switching to Simulation mode.
          </div>
        </div>
      ) : (
        <div className="bg-slate-900/50 border border-slate-700/40 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-800/60 border-b border-slate-700/40">
              <tr className="text-left text-xs text-slate-400 uppercase tracking-wide">
                <th className="px-4 py-2 font-semibold">Name</th>
                <th className="px-4 py-2 font-semibold">Dates</th>
                <th className="px-4 py-2 font-semibold">Days</th>
                <th className="px-4 py-2 font-semibold">Created</th>
                <th className="px-4 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sims.map(s => {
                const from = s.dates?.[0]
                const to = s.dates?.[s.dates.length - 1]
                const range = from === to ? fmtDateShort(from)
                  : from && to ? `${fmtDateShort(from)} – ${fmtDateShort(to)}` : '—'
                return (
                  <tr key={s.id} className="border-b border-slate-700/20 hover:bg-slate-800/30">
                    <td className="px-4 py-2 text-white font-medium">
                      {renameId === s.id ? (
                        <input
                          autoFocus
                          value={renameVal}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveRename()
                            else if (e.key === 'Escape') cancelRename()
                          }}
                          className="bg-slate-800 border border-blue-500/50 rounded px-2 py-1 text-sm text-white outline-none w-full"
                        />
                      ) : s.title}
                    </td>
                    <td className="px-4 py-2 text-slate-300 font-mono text-xs">{range}</td>
                    <td className="px-4 py-2 text-slate-400">{s.dates?.length || 0}</td>
                    <td className="px-4 py-2 text-slate-400 text-xs">{fmtCreated(s.createdAt)}</td>
                    <td className="px-4 py-2">
                      <div className="flex items-center justify-end gap-1.5">
                        {renameId === s.id ? (
                          <>
                            <button onClick={saveRename} title="Save name"
                                    className="p-1.5 rounded bg-green-500/20 hover:bg-green-500/30 text-green-300 cursor-pointer">
                              <CheckCircle2 size={12} />
                            </button>
                            <button onClick={cancelRename} title="Cancel"
                                    className="p-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 cursor-pointer">
                              <X size={12} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => startRename(s)} title="Rename"
                                    className="p-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 cursor-pointer">
                              <Edit3 size={12} />
                            </button>
                            <button onClick={() => handleOpen(s, '/map')}
                                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 text-xs font-medium cursor-pointer border border-blue-500/30">
                              <MapPin size={12} /> Open in Map
                            </button>
                            <button onClick={() => handleOpen(s, '/visual')}
                                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs font-medium cursor-pointer border border-sky-500/30">
                              <Eye size={12} /> Analytics
                            </button>
                            <button onClick={() => handleDuplicate(s)}
                                    title="Duplicate"
                                    className="p-1.5 rounded bg-slate-700/40 hover:bg-slate-700/60 text-slate-300 cursor-pointer">
                              <Copy size={12} />
                            </button>
                            <button onClick={() => setConfirmDel(s)}
                                    title="Delete"
                                    className="p-1.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-400 cursor-pointer">
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDel}
        onClose={() => setConfirmDel(null)}
        onConfirm={handleDelete}
        message={`Delete simulation "${confirmDel?.title}"? This cannot be undone.`}
      />
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// Main Database Page
// ═════════════════════════════════════════════════════════════════════════════
const TABS = [
  { id: 'airlines', label: 'Airlines & Flights', icon: Plane },
  { id: 'aircraft', label: 'Aircraft Types', icon: Plane },
  { id: 'stands', label: 'Stands', icon: DatabaseIcon },
  { id: 'constraints', label: 'Constraints', icon: Link2 },
  { id: 'simulations', label: 'Simulations', icon: BarChart3 },
  { id: 'history', label: 'History', icon: Clock },
]

export default function Database() {
  const [activeTab, setActiveTab] = useState('airlines')
  const [seedOpen, setSeedOpen] = useState(false)
  const { toasts, addToast, removeToast } = useToasts()

  // ── Seed state (preserved from original) ──
  const [seeding, setSeeding] = useState(false)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState(null)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)

  const handleSeed = async (force = false) => {
    setSeeding(true)
    setResult(null)
    setConfirmOverwrite(false)
    setProgress('Checking existing data...')

    const res = await seedDatabase(setProgress, force)

    if (res.alreadySeeded && !force) {
      setConfirmOverwrite(true)
      setSeeding(false)
      setResult(res)
      return
    }

    setResult(res)
    setSeeding(false)
  }

  return (
    <div>
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      {/* Page Header */}
      <div className="flex items-center gap-3 mb-6">
        <DatabaseIcon size={24} className="text-sky-400" />
        <h2 className="text-xl font-semibold text-white">Database Management</h2>
      </div>

      {/* ── Collapsible Seed Section ── */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-900 mb-6">
        <button
          onClick={() => setSeedOpen(!seedOpen)}
          className="w-full flex items-center justify-between px-6 py-4 cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Upload size={18} className="text-amber-400" />
            <span className="text-sm font-semibold text-white">Seed Database</span>
            <span className="text-xs text-slate-500">Admin</span>
          </div>
          {seedOpen ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
        </button>
        {seedOpen && (
          <div className="px-6 pb-6 border-t border-slate-700/50 pt-4">
            <p className="text-slate-400 text-sm mb-4">
              Uploads all stand definitions, airlines, aircraft types, and flight schedules to Firestore.
              This enables real-time sync across all operator workstations.
            </p>
            <div className="flex items-center gap-3">
              <button
                onClick={() => handleSeed(false)}
                disabled={seeding}
                className={`flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold transition-colors ${
                  seeding
                    ? 'bg-slate-700 text-slate-400 cursor-wait'
                    : 'bg-sky-600 hover:bg-sky-500 text-white cursor-pointer'
                }`}
              >
                {seeding ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                {seeding ? 'Seeding...' : 'Seed Database'}
              </button>
            </div>

            {progress && seeding && (
              <p className="mt-4 text-sm text-sky-400 flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />
                {progress}
              </p>
            )}

            {confirmOverwrite && (
              <div className="mt-4 p-4 rounded-lg bg-amber-500/10 border border-amber-500/30">
                <div className="flex items-center gap-2 text-sm font-medium text-amber-400 mb-2">
                  <AlertTriangle size={16} />
                  Database already seeded. Reseed will overwrite all data. Continue?
                </div>
                <div className="flex gap-3 mt-3">
                  <button
                    onClick={() => handleSeed(true)}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 hover:bg-amber-500 text-white cursor-pointer transition-colors"
                  >
                    <RefreshCw size={14} />
                    Overwrite & Reseed
                  </button>
                  <button
                    onClick={() => { setConfirmOverwrite(false); setResult(null) }}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-slate-300 cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {result && !confirmOverwrite && (
              <div className={`mt-4 p-4 rounded-lg border ${
                result.success
                  ? 'bg-green-500/10 border-green-500/30 text-green-400'
                  : 'bg-red-500/10 border-red-500/30 text-red-400'
              }`}>
                <div className="flex items-center gap-2 text-sm font-medium mb-1">
                  {result.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  {result.message}
                </div>
                {result.counts && (
                  <div className="text-xs mt-2 text-slate-400 space-y-1">
                    <div>Stands: <span className="text-white font-semibold">{result.counts.stands}</span></div>
                    <div>Airlines: <span className="text-white font-semibold">{result.counts.airlines}</span></div>
                    <div>Aircraft Types: <span className="text-white font-semibold">{result.counts.aircraftTypes}</span></div>
                    <div>Flights: <span className="text-white font-semibold">{result.counts.flights}</span></div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Tab Bar ── */}
      <div className="flex border-b border-slate-700/50 mb-6">
        {TABS.map(tab => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors border-b-2 cursor-pointer ${
                activeTab === tab.id
                  ? 'border-sky-400 text-sky-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* ── Tab Content ── */}
      {activeTab === 'airlines' && <AirlinesFlightsTab addToast={addToast} />}
      {activeTab === 'aircraft' && <AircraftTypesTab addToast={addToast} />}
      {activeTab === 'stands' && <StandsTab addToast={addToast} />}
      {activeTab === 'constraints' && <ConstraintsTab />}
      {activeTab === 'simulations' && <SimulationsTab addToast={addToast} />}
      {activeTab === 'history' && <DailyHistoryTab addToast={addToast} />}
    </div>
  )
}
