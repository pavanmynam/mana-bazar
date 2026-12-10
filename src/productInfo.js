// Fast product details for shop owners and salesmen:
// - names from the Mee Bazar master catalog of the shop's category (instant),
// - names + pack photos from Open Food Facts (free, no key) for branded packs,
// - a web photo is copied into our own storage so it never breaks later and
//   can teach the master catalog.
import { fetchMaster, uploadPhoto } from './store'

const OFF_SEARCH = 'https://search.openfoodfacts.org/search'
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const brandOf = (b) => String((Array.isArray(b) ? b[0] : String(b || '').split(',')[0]) || '').replace(/^[a-z]{2}:/i, '').trim()

export function niceName(brand, name) {
  const n = String(name || '').trim()
  const b = brandOf(brand)
  return b && !n.toLowerCase().includes(b.toLowerCase()) ? `${b} ${n}` : n
}

// Master items of one category, loaded once per page visit.
const masterCache = new Map()
export function masterFor(category) {
  if (!category) return Promise.resolve([])
  if (!masterCache.has(category)) {
    masterCache.set(category, fetchMaster(category).then((l) => l.filter((m) => m.active)).catch(() => { masterCache.delete(category); return [] }))
  }
  return masterCache.get(category)
}

// Best master matches for what was typed (word starts; the name's first word first).
export function matchMaster(list, q, max = 6) {
  const words = norm(q).split(' ').filter(Boolean)
  if (!words.length) return []
  const scored = []
  for (const m of list) {
    const n = norm(m.name)
    const parts = n.split(' ')
    // every typed word must start a word of the name ("ric" → Rice, not Turmeric)
    if (!words.every((w) => parts.some((x) => x.startsWith(w)))) continue
    const score = (n.startsWith(words[0]) ? 0 : 1) + n.length / 1000
    scored.push([score, m])
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, max).map(([, m]) => m)
}

// Branded packs from Open Food Facts. Returns [{ name, unit, image, code }] (photos first).
export async function searchWeb(q, signal) {
  // Plain words only (the search box speaks Lucene); the last word is a prefix,
  // so "aashir" already finds Aashirvaad.
  const words = String(q || '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim().split(/\s+/).filter(Boolean)
  if (words.join('').length < 4) return [] // shorter words bring random foreign packs
  const query = words.map((w, i) => (i === words.length - 1 && w.length >= 2 ? `${w}*` : w)).join(' ')
  try {
    const url = `${OFF_SEARCH}?q=${encodeURIComponent(query)}&page_size=24&fields=product_name,brands,quantity,image_front_small_url,code,countries`
    const r = await fetch(url, { signal })
    if (!r.ok) return []
    const j = await r.json()
    const seen = new Set()
    const out = []
    for (const p of j.hits || []) {
      if (!p.product_name) continue
      const name = niceName(p.brands, p.product_name)
      const key = norm(name) + '|' + norm(p.quantity)
      if (seen.has(key)) continue
      seen.add(key)
      const india = (p.countries || []).includes('en:india')
      out.push({ name, unit: String(p.quantity || '').trim(), image: p.image_front_small_url || null, code: p.code || '', india })
    }
    // Indian packs first, then packs with a photo.
    const rank = (x) => (x.india ? 0 : 2) + (x.image ? 0 : 1)
    return out.sort((a, b) => rank(a) - rank(b)).slice(0, 8)
  } catch {
    return []
  }
}

// Copy a web photo into Mee Bazar storage. Returns { url } or { error }.
// The 200 px search thumbnail is swapped for the 400 px one.
export async function importPhoto(url) {
  if (!url) return { error: 'No photo' }
  const big = url.replace(/\.200\.jpg$/, '.400.jpg')
  for (const u of big === url ? [url] : [big, url]) {
    try {
      const r = await fetch(u)
      if (!r.ok) continue
      const blob = await r.blob()
      if (!blob.type.startsWith('image/')) continue
      return await uploadPhoto(new File([blob], 'pack.jpg', { type: blob.type }))
    } catch { /* try the next size */ }
  }
  return { error: 'Could not load the photo' }
}
