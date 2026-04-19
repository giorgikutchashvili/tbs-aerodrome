// ═══════════════════════════════════════════════════════════
// STAND CATEGORIES + LINKED BLOCKS (authoritative runtime config)
//
// Fields:
//   categories          — accepted aircraft classes
//   isPBB               — has passenger boarding bridge
//   linkedBlocks        — stands blocked whenever this stand is in use
//   linkedBlocksByClass — class-dependent linked blocks (e.g. 8F: D blocks 9/10, E blocks 8/9/10)
//   bothOccupied        — pair is both marked occupied (not blocked_linked) when blockWhen matches
//   blockWhen           — classes that trigger linked blocks for this stand
// ═══════════════════════════════════════════════════════════

export const STANDS_CONFIG = {
  // ── PBB stands ──
  '100A': { categories: ['C'],         isPBB: true, linkedBlocks: ['100B'], blockWhen: ['D','E','F'] },
  '100B': { categories: ['C'],         isPBB: true, linkedBlocks: ['100A'], blockWhen: ['D','E','F'] },
  '101':  { categories: ['C'],         isPBB: true },
  '102':  { categories: ['C','D','E'], isPBB: true },
  '103':  { categories: ['C','D','E'], isPBB: true },

  // ── 104 pair — both occupied when D/E/F ──
  '104A': { categories: ['C'], linkedBlocks: ['104B'], blockWhen: ['D','E','F'], bothOccupied: true },
  '104B': { categories: ['C'], linkedBlocks: ['104A'], blockWhen: ['D','E','F'], bothOccupied: true },

  '105':  { categories: ['C'] },

  // ── 106E blocks 105 + 107D ──
  '106E': { categories: ['E'], linkedBlocks: ['105','107D'] },
  '107D': { categories: ['C'] },
  '108D': { categories: ['C','D'] },

  // ── 109D blocks 109 + 110 ──
  '109':  { categories: ['C'] },
  '109D': { categories: ['D'], linkedBlocks: ['109','110'] },
  '110':  { categories: ['C'] },

  // ── 111D blocks 110 + 111 ──
  '111':  { categories: ['C'] },
  '111D': { categories: ['D'], linkedBlocks: ['110','111'] },

  '112':  { categories: ['C'] },
  '113':  { categories: ['C'] },
  '114':  { categories: ['C'] },
  '115':  { categories: ['C'] },
  '116':  { categories: ['C'] },
  '117':  { categories: ['C'] },
  '118':  { categories: ['C'] },
  '119':  { categories: ['C'] },
  '120':  { categories: ['C'] },
  '121':  { categories: ['C'] },
  '122':  { categories: ['C'] },

  '1':    { categories: ['C'] },
  '2':    { categories: ['C'] },
  '3':    { categories: ['C'] },

  '4':    { categories: ['B'] },
  '5':    { categories: ['B'] },
  '5C':   { categories: ['C'], linkedBlocks: ['4','5'] },

  '6':    { categories: ['B'] },
  '7':    { categories: ['B'] },
  '7C':   { categories: ['C'], linkedBlocks: ['6','7'] },

  '8':    { categories: ['C'] },

  // 8F: class-dependent blocks
  '8F':   {
    categories: ['D','E','F'],
    linkedBlocksByClass: {
      D: ['9','10'],
      E: ['8','9','10'],
      F: ['8','9','10'],
    },
  },
  '9':    { categories: ['C'] },
  '9D':   { categories: ['C','D'] },
  '10':   { categories: ['C'] },

  '11':   { categories: ['C'] },
  '11F':  { categories: ['D','E','F'], linkedBlocks: ['11','12','13'] },
  '12':   { categories: ['C'] },
  '13':   { categories: ['C'] },

  '14':   { categories: ['B'] },
  '15':   { categories: ['B'] },
  '16':   { categories: ['B'] },
  '17':   { categories: ['B'] },

  '18':   { categories: ['C'] },
  '19':   { categories: ['C'] },
  '20':   { categories: ['C'] },
  '21':   { categories: ['D','E'] },
  '22':   { categories: ['D'] },
  '23':   { categories: ['C'] },
  '24':   { categories: ['C'] },
  '25':   { categories: ['C'] },
}

/**
 * For a given stand + class, which stands does an assignment block?
 * Returns `{ blocks: string[], bothOccupied: boolean }`.
 *   - bothOccupied=true means the linked stands are marked occupied alongside this one,
 *     not merely `blocked_linked` (e.g. 104A+104B with a wide-body).
 */
export function resolveBlocks(config, aircraftClass) {
  if (!config) return { blocks: [], bothOccupied: false }
  if (config.linkedBlocksByClass?.[aircraftClass]) {
    return { blocks: config.linkedBlocksByClass[aircraftClass], bothOccupied: false }
  }
  if (config.bothOccupied && config.blockWhen?.includes(aircraftClass)) {
    return { blocks: config.linkedBlocks || [], bothOccupied: true }
  }
  if (config.linkedBlocks?.length) {
    // Only active if blockWhen is undefined (always blocks) or class matches
    if (!config.blockWhen || config.blockWhen.includes(aircraftClass)) {
      return { blocks: config.linkedBlocks, bothOccupied: false }
    }
  }
  return { blocks: [], bothOccupied: false }
}
