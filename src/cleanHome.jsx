// The clean white customer home: line icons for the menu, categories that start with
// the shops near you, and a row of real items (with photos) from open shops nearby.
import { useMemo, useState } from 'react'
import { money } from './store'

const Line = ({ children }) => <svg className="ln-ico" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
export const NAV_ICON = {
  home: <Line><path d="M4 11 12 4l8 7v8.500a1 1 0 0 1-1 1h-4.500V14.500h-5v6H5a1 1 0 0 1-1-1z" /></Line>,
  cart: <Line><path d="M3 4h2.500l2.200 11h10l2-8H6.300" /><circle cx="9" cy="19" r="1.500" /><circle cx="16.500" cy="19" r="1.500" /></Line>,
  orders: <Line><path d="M4 8l8-4 8 4v8.500l-8 4-8-4zM4 8l8 4 8-4M12 12v8.500" /></Line>,
  account: <Line><rect x="3.500" y="6" width="17" height="13" rx="2.500" /><path d="M3.500 10.500h17M7.500 15h4" /></Line>,
  profile: <Line><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500q0-7 7.500-7t7.500 7" /></Line>,
}
export const SearchIcon = () => <Line><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></Line>

const TEXT = {
  en: { all: 'All categories', less: 'Show less', picks: 'From open shops near you', noFee: (m, km) => `Free delivery above ${m} within ${km} km` },
  te: { all: 'అన్ని విభాగాలు', less: 'తక్కువ చూపించు', picks: 'మీ దగ్గర తెరిచి ఉన్న షాపుల నుంచి', noFee: (m, km) => `${km} కి.మీ లోపు, ${m} పైన డెలివరీ ఉచితం` },
  hi: { all: 'सभी कैटेगरी', less: 'कम दिखाएँ', picks: 'आपके पास की खुली दुकानों से', noFee: (m, km) => `${km} किमी के अंदर, ${m} से ऊपर डिलीवरी मुफ़्त` },
}
const textOf = (lang) => TEXT[lang] || TEXT.en

const FIRST = 8 // two rows on a phone
export function CategoryGrid({ categories, shops, cat, setCat, label, lang }) {
  const t = textOf(lang)
  const [all, setAll] = useState(false)
  // Kinds of shops that are really near the customer come first; the rest keep the admin's order.
  const sorted = useMemo(() => {
    const here = new Set(shops.map((s) => s.category))
    return [...categories.filter((c) => here.has(c.id)), ...categories.filter((c) => !here.has(c.id))]
  }, [categories, shops])
  const shown = all ? sorted : sorted.filter((c, i) => i < FIRST || c.id === cat)
  return (
    <>
      <div className="cats">
        {shown.map((c) => (
          <button key={c.id} className={'cat' + (cat === c.id ? ' active' : '')} aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)}>
            <span>{c.icon}</span>
            <small>{label(c, lang)}</small>
          </button>
        ))}
      </div>
      {sorted.length > FIRST && <button className="cats-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.less : `${t.all} (${sorted.length})`}</button>}
    </>
  )
}

export function DeliveryLine({ settings, lang }) {
  return (
    <p className="fee-line">
      <svg className="ln-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.500 6.500h11v10h-11zM13.500 10h4l4 3.500v3h-8z" /><circle cx="7" cy="17.500" r="2" /><circle cx="17" cy="17.500" r="2" /></svg>
      {textOf(lang).noFee(money(settings.freeDeliveryAbove), settings.deliveryBaseKm)}
    </p>
  )
}

const PICKS = 12
// One item from each shop in turn (nearest first), so a big shop does not fill the row.
// Medicines are left out: they are not something to show to everyone.
export function pickItems(shops, products) {
  const lists = new Map(shops.filter((s) => s.open && s.category !== 'medical').slice(0, PICKS).map((s) => [s.id, { s, items: [] }]))
  const seen = new Set()
  for (const p of products) {
    const l = lists.get(p.shopId)
    if (!l || l.items.length >= PICKS || !p.inStock || p.rxRequired || !p.images[0] || !(p.price > 0)) continue
    const key = p.shopId + p.name.trim().toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    l.items.push(p)
  }
  const out = []
  for (let i = 0; i < PICKS && out.length < PICKS; i++) for (const { s, items } of lists.values()) if (items[i] && out.length < PICKS) out.push({ p: items[i], s })
  return out
}

export function NearbyPicks({ shops, products, openShop, lang }) {
  const picks = useMemo(() => pickItems(shops, products), [shops, products])
  if (picks.length < 3) return null
  return (
    <>
      <h3 className="section-title">{textOf(lang).picks}</h3>
      <div className="picks">
        {picks.map(({ p, s }) => (
          <button key={p.id} className="pick" onClick={() => openShop(s.id)}>
            <img src={p.images[0]} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />
            <b>{p.name.trim()}</b>
            <span className="pick-price">{money(p.price)}{p.mrp > p.price && <s>{money(p.mrp)}</s>} <small>{p.unit}</small></span>
            <small>{s.name}</small>
          </button>
        ))}
      </div>
    </>
  )
}
