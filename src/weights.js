import { parseSize, sizeFactor } from './size.js'

// Vegetables, fruits, meat and fish are sold by kg / grams and every weight has its own price.
// Each weight is its own product, so the cart, orders and stock work as usual:
// "Tomato" · unit "1 kg" · ₹40, "Tomato" · "500 g" · ₹20.
export const WEIGHTS = ['100 g', '200 g', '250 g', '500 g', '750 g', '1 kg', '2 kg', '3 kg', '5 kg', '10 kg']

// "500 g" -> 500, "1 kg" -> 1000; 0 when the size is not a weight ("1 bunch").
export function gramsOf(unit) {
  const s = parseSize(unit)
  const n = s ? Number(s.amount) : 0
  const u = s?.unit.toLowerCase()
  return n > 0 ? (u === 'kg' ? n * 1000 : u === 'g' ? n : 0) : 0
}
// Departments that sell by kg / grams: vegetables & fruits, chicken / mutton / fish.
export const sellsByWeight = (category) => category === 'fruits' || category === 'meat'
export const isWeighed = (category, unit) => sellsByWeight(category) && gramsOf(unit) > 0
export const sortWeights = (list) => [...list].sort((a, b) => gramsOf(a) - gramsOf(b))

const key = (s) => String(s || '').trim().toLowerCase()
// Every weight of the same item in the same shop, small to large.
export function weightsOf(p, list) {
  if (!gramsOf(p.unit)) return []
  return list.filter((x) => x.shopId === p.shopId && key(x.name) === key(p.name) && gramsOf(x.unit)).sort((a, b) => gramsOf(a.unit) - gramsOf(b.unit))
}

// Price of weight `to` when `from` costs `price`, in full rupees ('' when it can't be told).
export function weightPrice(price, from, to) {
  const f = sizeFactor(from, to)
  return f && Number(price) > 0 ? String(Math.max(1, Math.round(Number(price) * f))) : ''
}

// The customer sees one card per item. picks = { productId shown for that item, by name }.
// Not picked yet: 1 kg if it is in stock, else the first weight in stock.
export function oneCardPerItem(list, picks) {
  const groups = new Map()
  for (const p of list) if (gramsOf(p.unit)) groups.set(key(p.name), [...(groups.get(key(p.name)) || []), p])
  const done = new Set(), out = []
  for (const p of list) {
    const k = key(p.name), same = gramsOf(p.unit) ? groups.get(k) : null
    if (!same) { out.push(p); continue }
    if (done.has(k)) continue
    done.add(k)
    const on = same.filter((x) => x.inStock)
    out.push(same.find((x) => x.id === picks[k]) || on.find((x) => gramsOf(x.unit) === 1000) || on[0] || same[0])
  }
  return out
}
export const pickKey = (p) => key(p.name)
