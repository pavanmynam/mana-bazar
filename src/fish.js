import { parseInch } from './pots.js'

// Live fish are sold by the pair (or single) and the price depends on the size.
// Each size is its own product, so the cart, orders and stock work as usual:
// "Goldfish" · unit "1 pair · Small" · ₹60, "Goldfish" · "1 pair · Large" · ₹200.
export const FISH_SIZES = [['Small', 'చిన్నవి'], ['Medium', 'మధ్యస్థం'], ['Large', 'పెద్దవి'], ['Jumbo', 'చాలా పెద్దవి']]
export const FISH_PER = [['pair', 'Pair', 'జత (2)'], ['fish', 'Single', 'ఒక్కటి']]

const RE = /^1 (pair|fish)(?: · (Small|Medium|Large|Jumbo))?$/
export const fishUnit = (per, size = '') => `1 ${per}${size ? ` · ${size}` : ''}`
// "1 pair · Small" -> { per: 'pair', size: 'Small' }; null when it is not a fish unit.
export function parseFishUnit(unit) {
  const m = String(unit || '').trim().match(RE)
  return m ? { per: m[1], size: m[2] || '' } : null
}
export const isFishItem = (category, type, unit) => category === 'aquarium' && type === 'Fish' && (!unit || !!parseFishUnit(unit))

const rank = (unit) => { const f = parseFishUnit(unit); return f ? (f.per === 'pair' ? 0 : 10) + 1 + FISH_SIZES.findIndex(([s]) => s === f.size) : 99 }
const key = (s) => String(s || '').trim().toLowerCase()
// Every size of the same fish / pot in the same shop, small to large.
export function fishSizesOf(p, list) {
  if (parseInch(p.unit)) { // pots (and anything else) sold by inches: small to large
    return list.filter((x) => x.shopId === p.shopId && key(x.name) === key(p.name) && parseInch(x.unit)).sort((a, b) => parseInch(a.unit) - parseInch(b.unit))
  }
  if (!parseFishUnit(p.unit)) return []
  return list.filter((x) => x.shopId === p.shopId && key(x.name) === key(p.name) && parseFishUnit(x.unit)).sort((a, b) => rank(a.unit) - rank(b.unit))
}
// Keeps the sizes of one fish next to each other (at the place of its first size).
export function groupFishSizes(list) {
  if (!list.some((p) => parseFishUnit(p.unit) || parseInch(p.unit))) return list
  const done = new Set(), out = []
  for (const p of list) {
    if (done.has(p.id)) continue
    const same = fishSizesOf(p, list)
    for (const x of same.length ? same : [p]) { done.add(x.id); out.push(x) }
  }
  return out
}
