import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadLeaflet } from './pages/LiveMap'
import { gpsFix, reverseGeocode, searchPlaces } from './location'

// Set a place by hand: search the area (or paste a Google Maps link), then move
// the map until the pin is on the exact spot. Live GPS is only an extra button.
const HYD = { lat: 17.385, lng: 78.4867 }
const NEAR = 15 // must be zoomed in at least this much, or the pin is streets away

// "17.36, 78.55" or a full Google Maps link -> { lat, lng }
export function parsePlace(text) {
  const t = decodeURIComponent(String(text || '').replace(/%(?![0-9a-f]{2})/gi, '%25'))
  const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll|destination)=(?:loc:)?\s*(-?\d+\.\d+)\s*,[\s+]*(-?\d+\.\d+)/)
    || t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || t.match(/^\s*(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)\s*$/)
  if (!m) return null
  const lat = Number(m[1]), lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

export function PinSheet({ start, search = '', title = '📍 Location', onPick, onClose }) {
  const box = useRef(null)
  const map = useRef(null)
  const from = useRef(start?.lat != null ? start : null)
  const [q, setQ] = useState(search)
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [zoom, setZoom] = useState(0)

  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !box.current || map.current) return
      const p = from.current || HYD
      const m = L.map(box.current, { zoomControl: true }).setView([p.lat, p.lng], from.current ? 17 : 11)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
      m.on('zoomend', () => setZoom(m.getZoom()))
      m.on('click', (e) => m.panTo(e.latlng))
      map.current = m
      setZoom(m.getZoom())
      setTimeout(() => m.invalidateSize(), 350) // after the sheet's slide-up
    }).catch(() => setMsg('Map open avvaledu. Internet check chesi malli try cheyandi.'))
    return () => { dead = true; map.current?.remove(); map.current = null }
  }, [])
  const go = (p) => { setResults(null); setMsg(''); map.current?.setView([p.lat, p.lng], 17) }

  async function find() {
    const t = q.trim()
    const p = parsePlace(t)
    if (p) return go(p)
    if (/^https?:\/\//i.test(t)) return setMsg('Ee short link nunchi location teesukolemu. Area peru type cheyandi, leda map ni jarapandi.')
    if (t.length < 3) return setMsg('Area peru type cheyandi, e.g. "Nagole Hyderabad"')
    setBusy('find'); setMsg('')
    try {
      // A full door address is often not on the free map: then try its last parts (area, city).
      const parts = t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)
      let r = await searchPlaces(t)
      if (!r.length && parts.length > 2) r = await searchPlaces(parts.slice(-2).join(', '))
      setResults(r)
      if (!r.length) setMsg('Dorakaledu. Area + city type cheyandi (e.g. "Kothapet Hyderabad"), leda map ni jarapandi.')
    } catch { setMsg('Search pani cheyatledu. Map ni jarapandi.') }
    setBusy('')
  }
  async function live() {
    setBusy('gps'); setMsg('')
    try {
      const f = await gpsFix()
      go(f)
      if (f.accuracy > 100) setMsg(`GPS ${f.accuracy} m varaku tappu undochu. Map jaripi pin sari cheyandi.`)
    } catch { setMsg('Live location raledu. Parvaledu, area search chesi leda map jaripi pettandi.') }
    setBusy('')
  }
  async function save() {
    const c = map.current?.getCenter()
    if (!c) return
    setBusy('save')
    const lat = Math.round(c.lat * 1e6) / 1e6, lng = Math.round(c.lng * 1e6) / 1e6
    const label = await Promise.race([reverseGeocode(lat, lng), new Promise((r) => setTimeout(() => r(''), 2500))])
    onPick({ lat, lng, label: label || 'Map location' })
    onClose()
  }
  const far = zoom < NEAR
  return createPortal(
    <div className="sheet-backdrop pin-back" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div className="sheet pin-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <h3>{title}</h3>
        <div className="promo-row">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Area / colony leda Google Maps link" aria-label="Search area" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find() } }} />
          <button type="button" className="btn sm" disabled={!!busy} onClick={find}>{busy === 'find' ? '…' : '🔍 Search'}</button>
        </div>
        {results?.map((r) => (
          <button type="button" key={`${r.lat},${r.lng}`} className="loc-result" onClick={() => go(r)}><b>📍 {r.label}</b><small>{r.detail}</small></button>
        ))}
        {msg && <small className="error-text">{msg}</small>}
        <div className="pin-map"><div ref={box} /><span aria-hidden="true">📍</span></div>
        <small className="muted">Map ni jarapandi: pin correct place meeda undali · మ్యాప్ జరిపి పిన్ సరైన చోట పెట్టండి</small>
        <button type="button" className="btn ghost block" disabled={!!busy} onClick={live}>{busy === 'gps' ? '⏳ Location vetukutondi…' : '🎯 Live location vadandi (optional)'}</button>
        <button type="button" className="btn primary block" disabled={!!busy || !zoom || far} onClick={save}>{busy === 'save' ? '⏳' : far ? '🔎 Map inka zoom cheyandi' : '✅ Ide location, save'}</button>
      </div>
    </div>, document.body)
}

// Shop location: by hand on the map, or the live location of this phone.
export function ShopPlace({ lat, lng, address, onChange }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = lat != null && lng != null
  async function live() {
    if (set && !confirm('Shop location ni ippudu meeru unna chotuki marchala?')) return
    setBusy(true); setErr('')
    try {
      const f = await gpsFix()
      onChange({ lat: f.lat, lng: f.lng })
      if (f.accuracy > 100) setErr(`GPS ${f.accuracy} m varaku tappu undochu. "Map lo pettandi" nokki sari cheyandi.`)
    } catch { setErr('Live location raledu. "Map lo pettandi" nokki manual ga pettandi.') }
    setBusy(false)
  }
  return (
    <div className="shop-place">
      <b>📍 Shop location {set ? <small className="muted">✅ saved · <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer">Map lo chudandi</a></small> : <small className="error-text">inka pettaledu</small>}</b>
      <div className="photo-src">
        <button type="button" className="btn" onClick={() => setOpen(true)}>🗺️ Map lo pettandi</button>
        <button type="button" className="btn" disabled={busy} onClick={live}>{busy ? '⏳ Vetukutondi…' : '🎯 Live location'}</button>
      </div>
      {err && <small className="error-text">{err}</small>}
      {open && <PinSheet title="📍 Shop location" start={set ? { lat, lng } : null} search={address || ''} onClose={() => setOpen(false)} onPick={(p) => onChange({ lat: p.lat, lng: p.lng })} />}
    </div>
  )
}
