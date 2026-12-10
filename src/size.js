// Pack size helpers: "500 g" <-> { amount: 500, unit: 'g' }, and how much a
// size change scales the price (1 kg ₹120 → 2 kg ₹240, 500 g → ₹60).
export const SIZE_UNITS = ['g', 'kg', 'ml', 'L', 'pc', 'pcs', 'pack', 'unit', 'dozen', 'bunch', 'pair', 'm']
const BASE = { g: ['w', 1], kg: ['w', 1000], ml: ['v', 1], l: ['v', 1000], pc: ['n', 1], pcs: ['n', 1], piece: ['n', 1], pieces: ['n', 1], unit: ['n', 1], units: ['n', 1], dozen: ['n', 12] }

// null when the size is not "<number> <word>" (e.g. "per kg", "4 x 100 g").
export function parseSize(text) {
  // the number may be empty while it is being retyped ("kg")
  const m = String(text || '').trim().match(/^(\d*(?:\.\d*)?)\s*([A-Za-z]+)$/)
  if (!m) return null
  const u = m[2].toLowerCase() === 'l' ? 'L' : m[2]
  return { amount: m[1], unit: u }
}

export const formatSize = (amount, unit) => `${String(amount).trim()} ${unit}`.trim()

// Factor between two sizes of the same kind (weight / volume / count), else null.
export function sizeFactor(from, to) {
  const a = parseSize(from), b = parseSize(to)
  if (!a || !b) return null
  const ba = BASE[a.unit.toLowerCase()], bb = BASE[b.unit.toLowerCase()]
  if (!ba || !bb || ba[0] !== bb[0]) return null
  const x = Number(a.amount) * ba[1], y = Number(b.amount) * bb[1]
  return x > 0 && y > 0 ? y / x : null
}

export const scalePrice = (price, f) => (Number(price) > 0 && f ? Math.round(Number(price) * f * 100) / 100 : price)
