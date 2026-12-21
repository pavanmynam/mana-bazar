// Covers, cases and screen guards fit one phone only, so each phone model is its own product
// (own stock, own price): "Back Cover" · unit "For Vivo Y11 5G" · ₹212.
// The unit starts with "For ", so "5G" is never read as 5 grams.
const list = (brand, text) => [brand, text.split(',').map((m) => `${brand} ${m.trim()}`)]
// Phones in the shops now (checked December 2026). These are also the brand rows of the master
// catalog (supabase/seed/phones.sql, made by supabase/seed/phones.mjs) — change both together.
export const ON_SALE = [
  list('Samsung', 'Galaxy A07, Galaxy A07 5G, Galaxy A08, Galaxy A17 5G, Galaxy A26 5G, Galaxy A27 5G, Galaxy A36 5G, Galaxy A37 5G, Galaxy A56 5G, Galaxy A57 5G, Galaxy M08, Galaxy M17 5G, Galaxy M17e 5G, Galaxy M36 5G, Galaxy M47 5G, Galaxy F08, Galaxy F16 5G, Galaxy F17 5G, Galaxy F36 5G, Galaxy F70 5G, Galaxy F70e 5G, Galaxy F70 Pro 5G, Galaxy S24 FE, Galaxy S24 Ultra, Galaxy S25, Galaxy S25 FE, Galaxy S25 Ultra, Galaxy S26, Galaxy S26 FE, Galaxy S26 Ultra, Galaxy Z Fold 8, Galaxy Z Fold 8 Ultra'),
  list('Vivo', 'Y05, Y11 5G, Y19s 5G, Y21 5G, Y31 5G, Y31t 5G, Y51 Pro 5G, Y400 5G, T3 Lite 5G, T3x 5G, T3 Pro 5G, T3 Ultra, T4 5G, T4x 5G, T4R 5G, T4 Pro 5G, T4 Ultra, T5 Lite 5G, T5x 5G, T5 Pro 5G, S2 5G, V50, V60, V60e, V70, V70 FE, V70 Elite, V80 5G, V80 FE, V80 Lite 5G, X200 FE, X200T, X300, X300 FE, X300 Pro, X300 Ultra, X500, X500 Pro, X500 Pro Max'),
  list('Oppo', 'A3 5G, A3x 5G, A5 5G, A5x 5G, A5 Pro 5G, A6 5G, A6c, A6s, A6x, A6 Pro 5G, F29 5G, F29 Pro 5G, F31 5G, F31 Pro 5G, F31 Pro+ 5G, F33 5G, F33 Pro 5G, F35 5G, F35 Pro 5G, K13 5G, K13x 5G, K13 Turbo, K13 Turbo Pro, K14 5G, K14x 5G, K14 Plus, Reno 14, Reno 14 Pro, Reno 15, Reno 15c, Reno 15 Pro, Reno 15 Pro Mini, Reno 16 5G, Reno 16c 5G, Find X9, Find X9s, Find X9 Pro, Find X9 Ultra, Find X10, Find X10 Pro Max'),
  ['Redmi / Xiaomi', 'Redmi A4 5G, Redmi A5, Redmi A7, Redmi A7 Pro, Redmi A7 Pro 5G, Redmi 13 5G, Redmi 14C 5G, Redmi 15 5G, Redmi 15A 5G, Redmi 15C 5G, Redmi 17 5G, Redmi Note 14 5G, Redmi Note 14 SE 5G, Redmi Note 14 Pro 5G, Redmi Note 14 Pro+ 5G, Redmi Note 15 5G, Redmi Note 15 SE 5G, Redmi Note 15 Pro 5G, Redmi Note 15 Pro+ 5G, Redmi Note 17 5G, Redmi Note 17 Pro 5G, Redmi Note 17 Pro Max 5G, Redmi Turbo 5, Xiaomi 17T'.split(', ')],
  list('Realme', 'C71, C83 5G, C85 5G, C100x, 14 Pro 5G, 14 Pro+ 5G, 14 Pro Lite 5G, 15 5G, 15T 5G, 15x 5G, 15 Pro 5G, 16 5G, 16T 5G, 16x 5G, 16 Pro 5G, 16 Pro+ 5G, P3 5G, P3x 5G, P3 Pro 5G, P3 Ultra 5G, P4 5G, P4 Lite, P4R 5G, P4x 5G, P4 Pro 5G, P4 Power 5G, Narzo 80 Pro 5G, Narzo 90 5G, Narzo 90x 5G, Narzo 100 Lite 5G, Narzo 100x 5G, Narzo Power 5G, GT 7, GT 7T, GT 7 Pro, GT 8 Pro'),
  list('iPhone', '15, 16, 16e, 16 Plus, 17, 17e, 17 Pro, 17 Pro Max, Air, 18 Pro, 18 Pro Max'),
  list('OnePlus', '13R, 15, 15R, Nord 5, Nord 6, Nord CE 5, Nord CE 6, Nord CE 6 Lite, N6 5G, N6x 5G'),
  list('Poco', 'C71, C75 5G, C81, C81x, C85 5G, C85x, M7 5G, M7 Plus 5G, M7 Pro 5G, M8 5G, M8x 5G, M8 Power 5G, X7 5G, X7 Pro 5G, X8 5G, X8 Power 5G, X8 Pro, X8 Pro Max, F7'),
  list('Motorola', 'G35 5G, G37 5G, G37 Power 5G, G45 5G, G57 Power 5G, G67 Power 5G, G77 Power 5G, G86 Power 5G, G96 5G, G Max 5G, Edge 60, Edge 60 Fusion, Edge 60 Pro, Edge 60 Stylus, Edge 70, Edge 70 Fusion, Edge 70 Neo, Edge 70 Pro, Edge 70 Pro+, Edge 70 Max, Signature, Razr 60, Razr 60 Ultra'),
  list('iQOO', 'Z10 Lite 5G, Z11 5G, Z11x 5G, Z11 Lite 5G, Neo 10, 15, 15R'),
  list('Infinix', 'Smart 20, Smart 20 HD, Hot 60 5G, Hot 70 Pro 5G, Note 60 Pro 5G, Note Edge 5G, GT 30, GT 30 Pro, GT 50 Pro 5G'),
  list('Tecno', 'Spark Go 3, Spark 50, Spark 50 5G, Pop 9 5G, Pop X 5G, Pova 8 5G, Pova 8 Pro 5G, Pova Curve 2 5G, Pova Slim 5G'),
  list('Lava', 'Bold N1, Bold N1 5G, Bold N2 5G, Bold N4 Pro, Bold N4 Pro 5G, Bold 2 5G, Virat V1, Virat V1 5G, Virat V1 Pro 5G, Virat Curve 5G, Shark 2 Pro 5G, Storm Lite 5G, Blaze Duo 3 5G, Blaze AMOLED 2, Agni 4 5G'),
  list('Nothing', 'Phone 3, Phone 3a, Phone 3a Pro, Phone 4a, Phone 4a Pro'),
]
export const KEYPAD = ['Lava Gem', 'Lava Gem Power', 'Lava A1 Josh', 'Lava A1 Music', 'Lava A2 Smart', 'Lava A3 Torch', 'Lava A7 Torch', 'Lava Hero Shakti', 'Nokia 105', 'Nokia 106', 'Nokia 110', 'Nokia 125', 'Nokia 130', 'Nokia 150']
export const KEYPAD_TYPE = 'Keypad phones'
// Older phones: people still buy covers for them.
const OLDER = [
  list('Samsung', 'Galaxy A05, Galaxy A05s, Galaxy A06, Galaxy A06 5G, Galaxy A07, Galaxy A12, Galaxy A13, Galaxy A14, Galaxy A14 5G, Galaxy A15 5G, Galaxy A16 5G, Galaxy A17 5G, Galaxy A23, Galaxy A24, Galaxy A25 5G, Galaxy A26 5G, Galaxy A34 5G, Galaxy A35 5G, Galaxy A36 5G, Galaxy A54 5G, Galaxy A55 5G, Galaxy A56 5G, Galaxy M04, Galaxy M05, Galaxy M06 5G, Galaxy M12, Galaxy M13, Galaxy M14 5G, Galaxy M15 5G, Galaxy M16 5G, Galaxy M17 5G, Galaxy M32, Galaxy M33 5G, Galaxy M34 5G, Galaxy M35 5G, Galaxy M36 5G, Galaxy F04, Galaxy F05, Galaxy F06 5G, Galaxy F13, Galaxy F14 5G, Galaxy F15 5G, Galaxy F16 5G, Galaxy F17 5G, Galaxy F34 5G, Galaxy F36 5G, Galaxy F54 5G, Galaxy F55 5G, Galaxy S21 FE, Galaxy S22, Galaxy S23, Galaxy S23 FE, Galaxy S23 Ultra, Galaxy S24, Galaxy S24 FE, Galaxy S24 Ultra, Galaxy S25, Galaxy S25 FE, Galaxy S25 Ultra'),
  list('Vivo', 'Y02, Y11 5G, Y12, Y15, Y15s, Y16, Y17, Y17s, Y18, Y18e, Y18i, Y19, Y19 5G, Y19e, Y20, Y21, Y22, Y27, Y28 5G, Y28s 5G, Y29 5G, Y31, Y33s, Y33T, Y35, Y36, Y39 5G, Y56 5G, Y58 5G, Y75, Y100, Y200 5G, Y200e 5G, Y200 Pro 5G, Y300 5G, Y300 Plus 5G, Y400 5G, Y400 Pro 5G, T1 5G, T2 5G, T2x 5G, T3 5G, T3x 5G, T3 Lite 5G, T3 Pro 5G, T3 Ultra, T4 5G, T4x 5G, T4 Lite 5G, T4R 5G, V23 5G, V25, V27, V29, V29e, V30, V30e, V30 Pro, V40, V40e, V40 Pro, V50, V50e, V60, V60e, X100, X200, X200 Pro, X200 FE'),
  list('Oppo', 'A3 5G, A3x 5G, A3 Pro 5G, A5 5G, A5x 5G, A5 Pro 5G, A12, A15, A15s, A16, A16k, A17, A17k, A18, A31, A38, A53, A54, A55, A57, A58, A59 5G, A74 5G, A76, A77, A77s, A78, A78 5G, A79 5G, F17, F19, F19 Pro, F21 Pro, F21s Pro, F23 5G, F25 Pro 5G, F27 5G, F27 Pro+ 5G, F29 5G, F29 Pro 5G, F31 5G, F31 Pro 5G, K10, K12x 5G, K13 5G, K13x 5G, Reno 8, Reno 8T, Reno 10, Reno 11, Reno 11F, Reno 12, Reno 12 Pro, Reno 13, Reno 13 Pro, Reno 14, Reno 14 Pro'),
  ['Redmi / Xiaomi', 'Redmi 9, Redmi 9A, Redmi 9 Power, Redmi 10, Redmi 10 Prime, Redmi 10A, Redmi 11 Prime, Redmi 12, Redmi 12 5G, Redmi 12C, Redmi 13 5G, Redmi 13C, Redmi 13C 5G, Redmi 14C 5G, Redmi 15 5G, Redmi 15C 5G, Redmi A1, Redmi A2, Redmi A3, Redmi A3x, Redmi A4 5G, Redmi A5, Redmi Note 9, Redmi Note 10, Redmi Note 10 Pro, Redmi Note 10S, Redmi Note 11, Redmi Note 11 Pro, Redmi Note 11S, Redmi Note 12, Redmi Note 12 5G, Redmi Note 12 Pro 5G, Redmi Note 13 5G, Redmi Note 13 Pro 5G, Redmi Note 13 Pro+ 5G, Redmi Note 14 5G, Redmi Note 14 Pro 5G, Redmi Note 14 Pro+ 5G, Redmi Note 14 SE 5G, Redmi Note 15 5G, Xiaomi 11i, Xiaomi 14, Xiaomi 14 Civi, Xiaomi 15'.split(', ')],
  list('Realme', '8, 8 5G, 9 5G, 9i, 9 Pro 5G, 10, 10 Pro 5G, 11 5G, 11x 5G, 11 Pro 5G, 12 5G, 12+ 5G, 12x 5G, 12 Pro 5G, 12 Pro+ 5G, 13 5G, 13+ 5G, 13 Pro 5G, 13 Pro+ 5G, 14 5G, 14x 5G, 14T 5G, 14 Pro 5G, 14 Pro+ 5G, 15 5G, 15T 5G, 15 Pro 5G, C11, C12, C15, C21, C21Y, C25, C25s, C30, C30s, C31, C33, C35, C51, C53, C55, C61, C63, C63 5G, C65 5G, C67 5G, C71, C73 5G, C75 5G, Narzo 50, Narzo 50A, Narzo 60 5G, Narzo 60x 5G, Narzo 70 5G, Narzo 70x 5G, Narzo 70 Pro 5G, Narzo 70 Turbo 5G, Narzo 80x 5G, Narzo 80 Lite 5G, Narzo 80 Pro 5G, Narzo N53, Narzo N55, Narzo N61, Narzo N63, Narzo N65 5G, P1 5G, P2 Pro 5G, P3 5G, P3x 5G, P4 5G, GT 6, GT 6T, GT 7, GT 7T'),
  list('iPhone', '7, 7 Plus, 8, 8 Plus, X, XR, XS, XS Max, 11, 11 Pro, 11 Pro Max, 12, 12 mini, 12 Pro, 12 Pro Max, 13, 13 mini, 13 Pro, 13 Pro Max, 14, 14 Plus, 14 Pro, 14 Pro Max, 15, 15 Plus, 15 Pro, 15 Pro Max, 16, 16e, 16 Plus, 16 Pro, 16 Pro Max, 17, 17 Pro, 17 Pro Max, Air, SE 2020, SE 2022'),
  list('OnePlus', '9, 9R, 9RT, 9 Pro, 10R, 10T, 10 Pro, 11, 11R, 12, 12R, 13, 13R, 13s, Nord, Nord 2, Nord 2T, Nord 3, Nord 4, Nord 5, Nord CE, Nord CE 2, Nord CE 2 Lite, Nord CE 3, Nord CE 3 Lite, Nord CE 4, Nord CE 4 Lite, Nord CE 5'),
  list('Poco', 'C3, C31, C50, C51, C55, C61, C65, C71, C75 5G, F4, F5, F6, F7, M2, M3, M4 5G, M4 Pro, M5, M6 5G, M6 Plus 5G, M6 Pro 5G, M7 5G, M7 Plus 5G, M7 Pro 5G, X3, X4 Pro 5G, X5 5G, X5 Pro 5G, X6 5G, X6 Neo 5G, X6 Pro 5G, X7 5G, X7 Pro 5G'),
  list('Motorola', 'E13, G04, G04s, G05, G14, G24 Power, G32, G34 5G, G35 5G, G45 5G, G52, G54 5G, G64 5G, G73 5G, G84 5G, G85 5G, G86 Power 5G, G96 5G, Edge 40, Edge 40 Neo, Edge 50, Edge 50 Fusion, Edge 50 Neo, Edge 50 Pro, Edge 60, Edge 60 Fusion, Edge 60 Pro, Edge 60 Stylus'),
  list('iQOO', 'Z3 5G, Z5, Z6 5G, Z6 Lite 5G, Z7 5G, Z7s 5G, Z7 Pro 5G, Z9 5G, Z9x 5G, Z9 Lite 5G, Z9s 5G, Z9s Pro 5G, Z10 5G, Z10x 5G, Z10 Lite 5G, Z10R 5G, Neo 6, Neo 7, Neo 7 Pro, Neo 9 Pro, Neo 10, Neo 10R, 11, 12, 13'),
  list('Infinix', 'Hot 11, Hot 12, Hot 20, Hot 30, Hot 30i, Hot 40i, Hot 50 5G, Hot 50i, Hot 60 5G, Hot 60i, Note 12, Note 30 5G, Note 40 5G, Note 40 Pro 5G, Note 50x 5G, Note 50s 5G, Smart 7, Smart 8, Smart 8 HD, Smart 9 HD, Smart 10, Zero 30 5G, Zero 40 5G, GT 20 Pro, GT 30 Pro'),
  list('Tecno', 'Spark 8, Spark 9, Spark 10, Spark 10C, Spark 20, Spark 20C, Spark 30C 5G, Spark Go 2023, Spark Go 2024, Spark Go 1, Spark Go 2, Pop 7 Pro, Pop 8, Pop 9 5G, Pova 5, Pova 5 Pro 5G, Pova 6 Pro 5G, Pova 7 5G, Pova 7 Pro 5G, Camon 20, Camon 30 5G'),
  ['Other', ['Nothing Phone 1', 'Nothing Phone 2', 'Nothing Phone 2a', 'Nothing Phone 2a Plus', 'CMF Phone 1', 'CMF Phone 2 Pro', 'Google Pixel 6a', 'Google Pixel 7', 'Google Pixel 7a', 'Google Pixel 8', 'Google Pixel 8a', 'Google Pixel 9', 'Google Pixel 9a', 'Google Pixel 9 Pro', 'Google Pixel 10', 'Lava Agni 3', 'Lava Blaze 5G', 'Lava Blaze 2 5G', 'Lava Storm 5G', 'Lava Yuva 3', 'Nokia C12', 'Nokia C22', 'Nokia C32', 'Nokia G42 5G', 'Honor X9b', 'Honor 200']],
]
// Models to pick for a cover: new phones first. Any other model is typed by hand.
export const PHONES = [...new Set([...ON_SALE, ...OLDER].map(([b]) => b))].map((b) => {
  const seen = new Set()
  return [b, [...ON_SALE, ...OLDER].filter(([x]) => x === b).flatMap(([, l]) => l).filter((m) => { const k = m.toLowerCase(); return !seen.has(k) && seen.add(k) })]
}).sort((x, y) => (x[0] === 'Other') - (y[0] === 'Other'))
export const ALL_PHONES = PHONES.flatMap(([, l]) => l)
export const UNIVERSAL = 'all phones'

const IS = /\b(covers?|cases?|pouch(es)?|bumpers?|tempered|screen ?(guards?|protectors?)|glass ?guards?|lens ?(guards?|protectors?)|(mobile|phone|back) ?skins?)\b/i
const NOT = /\b(tv|fridge|refrigerator|washing|machine|ac|cooler|mixer|laptop|tab(let)?|ipad|watch|remote|air ?pods?|ear ?(buds?|phones?)|headphones?|neckband|charger|cable|power ?bank|bag|hard ?disk|camera|speaker|keyboard|stand)\b/i
export const isModelItem = (category, name) => (category === 'mobile' || category === 'electronics') && IS.test(name || '') && !NOT.test(name || '')

export const modelUnit = (m) => `For ${m}`
// "For Vivo Y11 5G" -> "Vivo Y11 5G"; '' when the size is not a phone model.
export const parseModel = (unit) => (String(unit || '').trim().match(/^For (\S.*)$/) || [])[1] || ''
// "+" matters: Realme 12 and Realme 12+ are two phones.
export const modelKey = (m) => String(m || '').toLowerCase().replace(/\s+/g, ' ').trim()
const squash = (s) => modelKey(s).replace(/[^a-z0-9+]/g, '')
// "y11", "vivo y 11", "note13" all find the phone.
export const findPhones = (q, list) => { const words = modelKey(q).split(' ').map(squash).filter(Boolean); return words.length ? list.filter((m) => words.every((w) => squash(m).includes(w))) : [] }
export const tidyModel = (s) => String(s || '').replace(/[·|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^for /i, '').slice(0, 40)
  .replace(/^(vivo|oppo|realme|samsung|redmi|poco|motorola|infinix|tecno|nothing|nokia|lava|honor|google)\b/i, (b) => b[0].toUpperCase() + b.slice(1).toLowerCase())

export const hasModel = (products, name, m) => products.some((p) => modelKey(p.name) === modelKey(name) && modelKey(parseModel(p.unit)) === modelKey(m))
// Every phone model this shop already has a cover / glass for.
export const shopModels = (products) => [...new Map(products.map((p) => parseModel(p.unit)).filter((m) => m && m !== UNIVERSAL).map((m) => [modelKey(m), m])).values()]
// models: { 'Vivo Y11 5G': price | '' } ('' = the common price) -> [{ unit, price }]
export const modelRows = (models, price) => Object.entries(models).map(([m, p]) => ({ unit: modelUnit(m), price: Number(p || price) }))

// Colours of an accessory (src/accessories.js) are shown to the customer the same way as phone models.
// "Colour Black · Original" -> "Black · Original"
export const parseColour = (unit) => (String(unit || '').trim().match(/^Colour (\S.*)$/) || [])[1] || ''
export const pickText = (unit) => parseModel(unit) || parseColour(unit)
const group = (p) => `${p.shopId}|${modelKey(p.name)}|${parseModel(p.unit) ? 'm' : 'c'}`
// Every phone model of the same item in the same shop, A to Z.
export function modelsOf(p, list) {
  if (!pickText(p.unit)) return []
  return list.filter((x) => pickText(x.unit) && group(x) === group(p)).sort((a, b) => a.unit.localeCompare(b.unit, 'en', { numeric: true }))
}
// The customer sees one card per item (the first one in stock), not one per phone.
export function oneCardPerModel(list) {
  const best = new Map()
  for (const p of list) if (pickText(p.unit) && (!best.has(group(p)) || (!best.get(group(p)).inStock && p.inStock))) best.set(group(p), p)
  const done = new Set()
  return list.flatMap((p) => {
    if (!pickText(p.unit)) return [p]
    if (done.has(group(p))) return []
    done.add(group(p))
    return [best.get(group(p))]
  })
}
export const sameModelPrice = (p, list) => modelsOf(p, list).filter((x) => x.id !== p.id && x.price === p.price)
// One model edited: a new name goes to all models; a new photo to those that had the same old photo or none.
export function shareModelEdit(old, now, list) {
  const same = modelsOf(old, list).filter((x) => x.id !== old.id)
  const out = []
  if (same.length && modelKey(now.name) !== modelKey(old.name)) out.push({ ids: same.map((x) => x.id), name: now.name.trim() })
  const was = old.images?.[0] || '', is = now.images?.[0] || ''
  const photo = is && is !== was && parseModel(old.unit) ? same.filter((x) => !x.images?.[0] || x.images[0] === was) : []
  if (photo.length) out.push({ ids: photo.map((x) => x.id), images: now.images })
  return out
}

// Smartphones are sold by RAM / storage and every one has its own price, so each is its own
// product: "Vivo Y11 5G" · unit "4/64 GB" · ₹18,999.
const BRANDS = ON_SALE.map(([b]) => b)
export const isPhoneType = (type) => BRANDS.includes(type) || type === KEYPAD_TYPE
const STARTS = /^(samsung galaxy|vivo|oppo|redmi|xiaomi|realme|iphone|apple iphone|oneplus|poco|motorola|moto|iqoo|infinix|tecno|lava|nothing phone|cmf phone|google pixel)\b/i
const ACCESSORY = /\b(buds?|adapter|adaptor|battery|display|combo|folder|holder|otg|airdopes?|pen|glass|strap|keypad)\b/i
export const isSmartphone = (category, name, type) => category === 'mobile' && type !== KEYPAD_TYPE && (BRANDS.includes(type) || STARTS.test(name || '')) && !IS.test(name || '') && !NOT.test(name || '') && !ACCESSORY.test(name || '')
export const STORAGE = ['3/64', '4/64', '4/128', '6/128', '6/256', '8/128', '8/256', '12/256', '12/512', '16/512']
export const IPHONE_STORAGE = ['128 GB', '256 GB', '512 GB', '1 TB']
export const storageUnit = (v) => (/[a-z]/i.test(v) ? v : `${v} GB`)
export const storageList = (name) => (/iphone/i.test(name || '') ? IPHONE_STORAGE : STORAGE)
// "8+128", "8 / 128gb" -> "8/128"
export const tidyStorage = (s) => {
  const t = String(s || '').trim()
  const two = t.match(/^(\d{1,2})\s*(?:gb)?\s*[/+ ]\s*(\d{1,4})\s*(gb|tb)?$/i)
  if (two) return /tb/i.test(two[3] || '') ? `${two[1]} GB/${two[2]} TB` : `${two[1]}/${two[2]}`
  const one = t.match(/^(\d{1,4})\s*(gb|tb)$/i)
  return one ? `${one[1]} ${one[2].toUpperCase()}` : ''
}
