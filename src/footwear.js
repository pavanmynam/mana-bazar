// Shoes, slippers and socks: one item comes in many colours and sizes.
// Each colour + size is its own product (own stock, own price, the colour's own photo), so the
// cart, orders and stock work as usual: "Sports Shoes" · unit "Black · Size 8" · ₹999.
export const COLOURS = [
  ['Black', 'నలుపు', '#1b1b1b'], ['White', 'తెలుపు', '#ffffff'], ['Brown', 'గోధుమ', '#7a4a24'], ['Tan', 'లేత గోధుమ', '#c98f4e'],
  ['Grey', 'బూడిద', '#8d939c'], ['Navy', 'ముదురు నీలం', '#1c2a5c'], ['Blue', 'నీలం', '#2f6fe0'], ['Red', 'ఎరుపు', '#d8322f'],
  ['Maroon', 'మెరూన్', '#7b1e2b'], ['Green', 'ఆకుపచ్చ', '#2e9e5b'], ['Yellow', 'పసుపు', '#f5c518'], ['Orange', 'ఆరెంజ్', '#f07f1b'],
  ['Pink', 'గులాబీ', '#f08db5'], ['Purple', 'ఊదా', '#7c4fd0'], ['Beige', 'క్రీమ్', '#e8d9bd'], ['Gold', 'బంగారు', '#d4af37'],
  ['Silver', 'వెండి', '#c4c9cf'], ['Multicolour', 'రంగురంగులు', 'conic-gradient(#d8322f,#f5c518,#2e9e5b,#2f6fe0,#7c4fd0,#d8322f)'],
]
export const colourCss = (name) => COLOURS.find(([c]) => c === name)?.[2] || '#ddd'
export const SIZE_GROUPS = [
  ['adult', 'Peddalu · 3-12', ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12']],
  ['kids', 'Pillalu · Kids', ['Kids 4', 'Kids 5', 'Kids 6', 'Kids 7', 'Kids 8', 'Kids 9', 'Kids 10', 'Kids 11', 'Kids 12', 'Kids 13', 'Kids 1', 'Kids 2']],
  ['letters', 'Small / Big · Socks', ['Free', 'S', 'M', 'L', 'XL']],
  ['euro', 'Euro · 36-45', ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45']],
]
// One tap picks the usual run of sizes: [label, first, last].
export const SIZE_RANGES = {
  adult: [['Gents 6-10', '6', '10'], ['Gents 7-11', '7', '11'], ['Ladies 4-8', '4', '8']],
  kids: [['Chinna 4-10', 'Kids 4', 'Kids 10'], ['Pedda 11-2', 'Kids 11', 'Kids 2']],
  letters: [['S-XL', 'S', 'XL']],
  euro: [['Gents 40-44', '40', '44'], ['Ladies 36-40', '36', '40']],
}
export const rangeOf = (group, from, to) => { const l = SIZE_GROUPS.find(([g]) => g === group)[2]; return l.slice(l.indexOf(from), l.indexOf(to) + 1) }
const ORDER = [...SIZE_GROUPS[1][2], ...SIZE_GROUPS[0][2], ...SIZE_GROUPS[2][2], ...SIZE_GROUPS[3][2]]
const NOT_WORN = /\b(polish|laces?|insoles?|brush|shoe ?horn|cleaner|spray|cream|shiner|bag|rack|glue)\b/i

// Worn items of a footwear shop are sold by colour and size; polish, laces… are not.
export const isShoe = (category, name) => category === 'footwear' && String(name || '').trim().length > 1 && !NOT_WORN.test(name)
export const shoeUnit = (colour, size) => {
  const s = !size ? '1 pair' : size === 'Free' ? 'Free size' : `Size ${size}`
  return colour ? `${colour} · ${s}` : s
}
// "Black · Size 8" -> { colour: 'Black', size: '8' }; null when it has neither (e.g. "1 pair").
export function parseShoe(unit) {
  const m = String(unit || '').trim().match(/^(?:([^·]+?) · )?(?:Size (\S.*)|(Free size)|1 pair)$/)
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return { colour: m[1] || '', size: m[3] ? 'Free' : m[2] || '' }
}
const rank = (s) => { const i = ORDER.indexOf(s); return i < 0 ? 900 + (Number(s) || 0) : i }
export const sortSizes = (list) => [...list].sort((a, b) => rank(a) - rank(b))
export const sizeText = (s) => (s === 'Free' ? 'Free size' : s)

const key = (s) => String(s || '').trim().toLowerCase()
// Every colour and size of the same item in the same shop.
export function shoesOf(p, list) {
  if (!parseShoe(p.unit)) return []
  return list.filter((x) => x.shopId === p.shopId && key(x.name) === key(p.name) && parseShoe(x.unit))
    .sort((a, b) => rank(parseShoe(a.unit).size) - rank(parseShoe(b.unit).size))
}
// After one size is edited: its new photo goes to the other sizes of that colour (not over another
// photo they have), and a new name goes to every colour and size so the item stays together.
// -> [{ ids, name?, images? }]
export function shareEdit(old, now, list) {
  const same = shoesOf(old, list).filter((x) => x.id !== old.id)
  const was = old.images?.[0] || '', is = now.images?.[0] || ''
  const out = []
  if (key(now.name) !== key(old.name) && same.length) out.push({ ids: same.map((x) => x.id), name: now.name.trim() })
  const c = parseShoe(old.unit)?.colour
  const photo = is && is !== was ? same.filter((x) => parseShoe(x.unit).colour === c && (x.images?.[0] || '') === was) : []
  const bare = is ? same.filter((x) => parseShoe(x.unit).colour === c && !x.images?.[0] && !photo.includes(x)) : []
  if (photo.length || bare.length) out.push({ ids: [...photo, ...bare].map((x) => x.id), images: now.images })
  return out
}
// The customer sees one card per item (the first one in stock), not one per size.
export function oneCardPerShoe(list) {
  const groups = new Map(), done = new Set(), out = []
  const id = (p) => `${p.shopId}|${key(p.name)}`
  for (const p of list) if (parseShoe(p.unit)) groups.set(id(p), [...(groups.get(id(p)) || []), p])
  for (const p of list) {
    const same = parseShoe(p.unit) ? shoesOf(p, groups.get(id(p))) : []
    if (same.length < 2) { out.push(p); continue }
    if (done.has(id(p))) continue
    done.add(id(p))
    out.push(same.find((x) => x.inStock && x.images?.[0]) || same.find((x) => x.inStock) || same[0])
  }
  return out
}
// "3 colours · size 6-10"
export function shoeSummary(all) {
  const on = all.map((x) => parseShoe(x.unit))
  const colours = new Set(on.map((x) => x.colour).filter(Boolean)), sizes = sortSizes(new Set(on.map((x) => x.size).filter(Boolean)))
  const range = sizes.length > 1 ? `size ${sizeText(sizes[0])} - ${sizeText(sizes[sizes.length - 1])}` : sizes.length ? (sizes[0] === 'Free' ? 'Free size' : `size ${sizes[0]}`) : ''
  return [colours.size > 1 ? `${colours.size} colours` : [...colours][0], range].filter(Boolean).join(' · ')
}

// The form's choices. colours: { Black: photoUrl | '' }, sizes: { 8: price | '' } ('' = the common price).
export const emptyShoe = { colours: {}, sizes: {} }
// -> [{ unit, price, images }] for every colour x size that the shop does not have yet.
export function shoeRows(v, price, images, have) {
  const colours = Object.keys(v.colours), sizes = sortSizes(Object.keys(v.sizes))
  return (colours.length ? colours : ['']).flatMap((c) => (sizes.length ? sizes : ['']).map((s) => {
    const own = v.colours[c]
    return { unit: shoeUnit(c, s), price: Number(v.sizes[s] || price), images: own ? [own, ...images.filter((u) => u !== own)].slice(0, 3) : images }
  })).filter((r) => !have(r.unit))
}

// One brand has many models ("Sparx sandals" for ₹789 and another for ₹369), so a colour + size that is
// already in the shop is either another model (its own item) or a new price for the same item.
// The person chooses: v.mode = 'new' (with v.model, its name or number) or 'price'.
export function nextModel(name, products) {
  const base = String(name || '').trim().replace(/ Model \d+$/i, '')
  let n = 2
  while (products.some((p) => key(p.name) === key(`${base} Model ${n}`))) n++
  return { base, model: `Model ${n}` }
}
// -> { name, add: [rows], update: [rows with id], clash: how many are in the shop, was: their prices, ask: '' | 'choice' | 'model' }
export function shoePlan(v, { name, price, images }, products) {
  const rows = shoeRows(v, price, images, () => false)
  const inShop = (n) => new Map(products.filter((p) => key(p.name) === key(n)).map((p) => [p.unit, p]))
  const mine = inShop(name), own = [...mine.values()].find((p) => parseShoe(p.unit))?.name // keep the shop's spelling
  const clash = Object.keys(v.sizes).length || Object.keys(v.colours).length ? rows.filter((r) => mine.has(r.unit)) : []
  const rest = rows.filter((r) => !mine.has(r.unit))
  const out = { name: (own || String(name || '')).trim(), add: rest, update: [], clash: clash.length, was: [...new Set(clash.map((r) => mine.get(r.unit).price))], ask: '' }
  if (!clash.length) return out
  if (v.mode === 'new') {
    const { base, model } = nextModel(own || name, products)
    const full = `${base} ${(v.model || '').trim() || model}`, taken = inShop(full)
    return { ...out, name: full, add: rows, ask: rows.some((r) => taken.has(r.unit)) ? 'model' : '' }
  }
  if (v.mode === 'price') return { ...out, update: clash.map((r) => ({ ...r, id: mine.get(r.unit).id, mrp: mine.get(r.unit).mrp })) }
  // Nothing chosen yet. Same price and some new sizes: only the new ones are added, no question.
  const samePrice = clash.every((r) => !(r.price > 0) || mine.get(r.unit).price === r.price)
  return { ...out, ask: rest.length && samePrice ? '' : 'choice' }
}
// The other colours and sizes of this item that have the same price (they can change together).
export const samePriced = (p, list) => shoesOf(p, list).filter((x) => x.id !== p.id && x.price === p.price)
