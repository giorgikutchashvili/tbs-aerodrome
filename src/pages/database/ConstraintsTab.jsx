import { useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { STANDS_CONFIG } from '../../data/standsConfig'

/**
 * Flatten STANDS_CONFIG into display rows. Each stand with `linkedBlocksByClass`
 * produces one row per group of classes that map to the same blocked set.
 */
function buildRows() {
  const rows = []
  for (const [standId, cfg] of Object.entries(STANDS_CONFIG)) {
    const cats = (cfg.categories || []).join(',') || '—'
    const hasByClass = cfg.linkedBlocksByClass && Object.keys(cfg.linkedBlocksByClass).length > 0
    const hasSimple = (cfg.linkedBlocks || []).length > 0

    if (!hasByClass && !hasSimple) continue // stand has no constraint

    if (hasByClass) {
      // Group classes that share the same blocked-set
      const groups = new Map()
      for (const [cls, blocks] of Object.entries(cfg.linkedBlocksByClass)) {
        const key = [...blocks].sort().join(',')
        if (!groups.has(key)) groups.set(key, { blocks, classes: [] })
        groups.get(key).classes.push(cls)
      }
      for (const { blocks, classes } of groups.values()) {
        rows.push({
          stand: standId,
          accepts: cats,
          whenClass: classes.join(','),
          blocks: blocks.join(', '),
          type: cfg.bothOccupied ? 'Occupied' : 'Blocked',
        })
      }
    }
    if (hasSimple) {
      rows.push({
        stand: standId,
        accepts: cats,
        whenClass: cfg.blockWhen?.length ? cfg.blockWhen.join(',') : 'Any',
        blocks: cfg.linkedBlocks.join(', '),
        type: cfg.bothOccupied ? 'Occupied' : 'Blocked',
      })
    }
  }
  // Sort by stand id for stable display
  return rows.sort((a, b) => a.stand.localeCompare(b.stand, undefined, { numeric: true }))
}

export default function ConstraintsTab() {
  const rows = useMemo(buildRows, [])
  const [search, setSearch] = useState('')

  const filtered = search.trim()
    ? rows.filter(r => {
        const q = search.toLowerCase()
        return r.stand.toLowerCase().includes(q)
          || r.blocks.toLowerCase().includes(q)
          || r.whenClass.toLowerCase().includes(q)
      })
    : rows

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Constraints</h2>
          <p className="text-xs text-slate-400 mt-1">
            Linked-stand rules from <code className="text-slate-300">standsConfig.js</code>.
            Shows how each stand affects its neighbors when in use.
          </p>
        </div>
        <input
          type="text" placeholder="Search stand / class..."
          value={search} onChange={e => setSearch(e.target.value)}
          className="bg-slate-800 border border-slate-700/50 rounded px-3 py-1.5 text-sm text-white placeholder-slate-500 outline-none focus:border-blue-500/60"
        />
      </div>

      <div className="mb-3 flex items-start gap-2 p-3 rounded bg-blue-500/10 border border-blue-500/25 text-xs text-slate-300">
        <Info size={13} className="text-blue-300 mt-0.5 flex-shrink-0" />
        <span>
          Constraints are currently defined in code. Editing rules in the UI and writing back
          to Firestore isn't wired yet — use the Stands tab to modify per-stand categories/PBB,
          and edit <code className="text-slate-100">src/data/standsConfig.js</code> to change linked blocks.
        </span>
      </div>

      <div className="bg-slate-900/50 border border-slate-700/40 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-800/60 border-b border-slate-700/40">
            <tr className="text-left text-xs text-slate-400 uppercase tracking-wide">
              <th className="px-4 py-2 font-semibold">Stand</th>
              <th className="px-4 py-2 font-semibold">Accepts</th>
              <th className="px-4 py-2 font-semibold">When Class Used</th>
              <th className="px-4 py-2 font-semibold">Blocks</th>
              <th className="px-4 py-2 font-semibold">Type</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500 text-sm">
                  No constraints match.
                </td>
              </tr>
            )}
            {filtered.map((r, i) => (
              <tr key={i} className="border-b border-slate-700/20 hover:bg-slate-800/30">
                <td className="px-4 py-2 text-white font-mono font-medium">{r.stand}</td>
                <td className="px-4 py-2 text-slate-300 font-mono text-xs">{r.accepts}</td>
                <td className="px-4 py-2 text-slate-300 font-mono text-xs">{r.whenClass}</td>
                <td className="px-4 py-2 text-amber-300 font-mono text-xs">{r.blocks}</td>
                <td className="px-4 py-2">
                  <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                    r.type === 'Occupied'
                      ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                      : 'bg-slate-500/15 text-slate-300 border border-slate-500/25'
                  }`}>{r.type}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
