import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Trash2, Copy, X, Play, Pencil, Check } from 'lucide-react'
import {
  onSimulationsSnapshot, createSimulation, deleteSimulation, duplicateSimulation,
  renameSimulation,
} from '../firebase/firestore'
import DateRangeCalendar, { expandRange } from './DateRangeCalendar'

function fmtDate(ymd) {
  if (!ymd) return ''
  const d = new Date(ymd + 'T00:00:00')
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export default function SimulationsPanel({ open, onClose, selectedId, onSelect }) {
  const [sims, setSims] = useState([])
  const [newOpen, setNewOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(null) // sim object
  const [renameId, setRenameId] = useState(null)
  const [renameVal, setRenameVal] = useState('')

  useEffect(() => {
    if (!open) return
    const unsub = onSimulationsSnapshot(setSims)
    return unsub
  }, [open])

  if (!open) return null

  const handleSelect = (simId) => {
    onSelect(simId)
    onClose()
  }

  const handleDuplicate = async (sim) => {
    try {
      await duplicateSimulation(sim.id, `${sim.title} (copy)`)
    } catch (e) { console.error(e) }
  }

  const handleDelete = async () => {
    if (!confirmDel) return
    const id = confirmDel.id
    setConfirmDel(null)
    try {
      await deleteSimulation(id)
      if (selectedId === id) onSelect(null)
    } catch (e) { console.error(e) }
  }

  const startRename = (sim) => { setRenameId(sim.id); setRenameVal(sim.title) }
  const cancelRename = () => { setRenameId(null); setRenameVal('') }
  const saveRename = async () => {
    const id = renameId, val = renameVal.trim()
    if (!id || !val) { cancelRename(); return }
    try { await renameSimulation(id, val) } catch (e) { console.error(e) }
    cancelRename()
  }

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1200,
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 520, maxWidth: '100%', maxHeight: '80vh', overflow: 'hidden',
          background: '#0f172a', border: '1px solid #1e293b', borderRadius: 12,
          boxShadow: '0 25px 50px rgba(0,0,0,0.5)', color: '#e6edf3',
          display: 'flex', flexDirection: 'column',
        }}
      >
        <div style={{
          padding: '14px 18px', borderBottom: '1px solid #1e293b',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>📋</span>
            <span style={{ fontSize: 15, fontWeight: 700 }}>Simulations</span>
          </div>
          <button onClick={onClose} style={iconBtn}><X size={16} /></button>
        </div>

        <div style={{ padding: 14 }}>
          <button onClick={() => setNewOpen(true)} style={{
            width: '100%', padding: '10px 14px', borderRadius: 8,
            background: '#2563eb', color: '#fff', border: 'none', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            fontSize: 13, fontWeight: 600,
          }}>
            <Plus size={15} /> New Simulation
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0 14px 14px' }}>
          {sims.length === 0 && (
            <div style={{ padding: '24px 8px', textAlign: 'center', color: '#64748b', fontSize: 12 }}>
              No simulations yet. Create one to get started.
            </div>
          )}
          {sims.map(s => {
            const isActive = s.id === selectedId
            return (
              <div key={s.id} style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px',
                borderRadius: 8, marginBottom: 6,
                background: isActive ? 'rgba(37,99,235,0.15)' : 'rgba(255,255,255,0.03)',
                border: `1px solid ${isActive ? 'rgba(37,99,235,0.4)' : 'rgba(255,255,255,0.06)'}`,
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {renameId === s.id ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input
                        autoFocus
                        value={renameVal}
                        onChange={(e) => setRenameVal(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveRename()
                          else if (e.key === 'Escape') cancelRename()
                        }}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          width: '100%', padding: '4px 8px', borderRadius: 5,
                          background: '#161b22', border: '1px solid rgba(59,130,246,0.5)',
                          color: '#e6edf3', fontSize: 13, fontWeight: 600, outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#e6edf3',
                                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.title}
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    {s.dates.length === 0
                      ? 'No dates'
                      : <>{s.dates.length} day{s.dates.length !== 1 ? 's' : ''}
                          {' · '}{fmtDate(s.dates[0])}
                          {s.dates.length > 1 && <> – {fmtDate(s.dates[s.dates.length - 1])}</>}</>}
                  </div>
                </div>
                {renameId === s.id ? (
                  <>
                    <button onClick={(e) => { e.stopPropagation(); saveRename() }} title="Save name"
                            style={{ ...iconBtn, color: '#34d399' }}>
                      <Check size={13} />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); cancelRename() }} title="Cancel"
                            style={iconBtn}>
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <button onClick={(e) => { e.stopPropagation(); startRename(s) }} title="Rename"
                          style={iconBtn}>
                    <Pencil size={13} />
                  </button>
                )}
                <button onClick={() => handleDuplicate(s)} title="Duplicate" style={iconBtn}>
                  <Copy size={13} />
                </button>
                <button onClick={() => setConfirmDel(s)} title="Delete"
                        style={{ ...iconBtn, color: '#f87171' }}>
                  <Trash2 size={13} />
                </button>
                <button onClick={() => handleSelect(s.id)} title="Open" style={{
                  padding: '6px 10px', borderRadius: 6, background: '#3b82f6',
                  color: '#fff', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600,
                }}>
                  <Play size={11} fill="#fff" /> Open
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {newOpen && (
        <NewSimulationModal
          onCancel={() => setNewOpen(false)}
          onCreate={async ({ title, dates }) => {
            try {
              const id = await createSimulation({ title, dates })
              setNewOpen(false)
              onSelect(id)
              onClose()
            } catch (e) { console.error(e); alert('Failed to create simulation') }
          }}
        />
      )}

      {confirmDel && (
        <div
          onClick={() => setConfirmDel(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1300,
            background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <div onClick={(e) => e.stopPropagation()} style={{
            width: 360, padding: 20, borderRadius: 10,
            background: '#0f172a', border: '1px solid #1e293b', color: '#e6edf3',
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
              Delete simulation?
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 16 }}>
              "{confirmDel.title}" will be permanently deleted. Live stand data is not affected.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setConfirmDel(null)} style={{
                padding: '7px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                background: 'rgba(255,255,255,0.06)', color: '#cbd5e1', border: 'none',
              }}>Cancel</button>
              <button onClick={handleDelete} style={{
                padding: '7px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                background: '#ef4444', color: '#fff', border: 'none', fontWeight: 600,
              }}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}

function NewSimulationModal({ onCancel, onCreate }) {
  const [title, setTitle] = useState('')
  const [range, setRange] = useState({ from: null, to: null })
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!title.trim()) return
    setBusy(true)
    const dates = expandRange(range) // [] when no dates picked — stand-only simulation
    await onCreate({ title: title.trim(), dates })
    setBusy(false)
  }

  return createPortal(
    <div onClick={onCancel} style={{
      position: 'fixed', inset: 0, zIndex: 1300,
      background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: 420, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto',
        background: '#0f172a', border: '1px solid #1e293b',
        borderRadius: 10, padding: 20, color: '#e6edf3',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>New Simulation</div>
          <button onClick={onCancel} style={iconBtn}><X size={16} /></button>
        </div>

        <label style={lbl}>სიმულაციის სახელი</label>
        <input autoFocus value={title} onChange={e => setTitle(e.target.value)}
               placeholder="ივლისი სცენარი 1" style={inp} />

        <label style={{ ...lbl, marginTop: 14 }}>Date range (optional)</label>
        <DateRangeCalendar value={range} onChange={setRange} />
        <div style={{ fontSize: 10, color: '#64748b', marginTop: 6 }}>
          Click a start date, then an end date. Leave empty for a stand-only simulation.
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onCancel} style={{
            padding: '8px 14px', borderRadius: 6, fontSize: 13, cursor: 'pointer',
            background: 'rgba(255,255,255,0.06)', color: '#cbd5e1', border: 'none',
          }}>Cancel</button>
          <button onClick={submit} disabled={busy || !title.trim()} style={{
            padding: '8px 14px', borderRadius: 6, fontSize: 13, cursor: busy || !title.trim() ? 'not-allowed' : 'pointer',
            background: busy || !title.trim() ? '#1e40af' : '#2563eb',
            opacity: busy || !title.trim() ? 0.6 : 1,
            color: '#fff', border: 'none', fontWeight: 600,
          }}>Create</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

const iconBtn = {
  width: 28, height: 28, borderRadius: 6, border: 'none',
  background: 'rgba(255,255,255,0.05)', color: '#cbd5e1', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
}
const lbl = { display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 6, fontWeight: 500 }
const inp = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 6,
  background: '#161b22', border: '1px solid rgba(255,255,255,0.12)',
  color: '#e6edf3', fontSize: 13, outline: 'none',
}
