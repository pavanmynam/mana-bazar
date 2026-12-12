import { useEffect, useRef, useState } from 'react'

// Order tracking map (Zepto / Swiggy style): shop → customer's home, the real
// road route, and the rider's bike gliding smoothly between GPS updates and
// facing the way they ride. Leaflet + free OpenStreetMap tiles + the free OSRM
// router, loaded only when a map is opened, so the main app stays small.
// `rider` = live GPS from the delivery partner app; without it, after pickup,
// the position is estimated along the route from the order's progress.
// onTrip({ km, mins, near }) reports the road distance left to the customer.
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
const OSRM = 'https://router.project-osrm.org/route/v1/driving/'
const CITY_KMH = 20

let leafletReady = null
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L)
  leafletReady ||= new Promise((resolve, reject) => {
    const css = document.createElement('link')
    css.rel = 'stylesheet'; css.href = LEAFLET_CSS
    document.head.appendChild(css)
    const js = document.createElement('script')
    js.src = LEAFLET_JS
    js.onload = () => resolve(window.L)
    js.onerror = () => { leafletReady = null; reject(new Error('map failed to load')) }
    document.head.appendChild(js)
  })
  return leafletReady
}

// ---- geometry ----
const R = 6371
const rad = (d) => (d * Math.PI) / 180
function km(a, b) {
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
function bearing(a, b) { // degrees, 0 = north, 90 = east
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]))
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]))
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}
// Road distance left from p to the end of the route (nearest route point onward).
function leftOnRoute(route, p) {
  let best = 0, bestD = Infinity
  route.forEach((q, i) => { const d = km(p, q); if (d < bestD) { bestD = d; best = i } })
  let s = bestD
  for (let i = best; i < route.length - 1; i++) s += km(route[i], route[i + 1])
  return s
}
function pointAlong(route, t) { // 0..1 along the route
  let total = 0
  const seg = route.slice(1).map((q, i) => { const d = km(route[i], q); total += d; return d })
  let want = total * t
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i]) { const f = seg[i] ? want / seg[i] : 0; return [route[i][0] + (route[i + 1][0] - route[i][0]) * f, route[i][1] + (route[i + 1][1] - route[i][1]) * f] }
    want -= seg[i]
  }
  return route[route.length - 1]
}
const routeCache = new Map()
async function roadRoute(a, b) {
  const key = [a, b].map((p) => p.map((x) => x.toFixed(4)).join(',')).join('|')
  if (routeCache.has(key)) return routeCache.get(key)
  const job = (async () => {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000)
      const r = await fetch(`${OSRM}${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`, { signal: ctl.signal })
      clearTimeout(t)
      const j = await r.json()
      const c = j?.routes?.[0]?.geometry?.coordinates
      return Array.isArray(c) && c.length > 1 ? c.map(([lng, lat]) => [lat, lng]) : null
    } catch { return null }
  })()
  routeCache.set(key, job)
  const out = await job
  if (!out) routeCache.delete(key) // try again next time
  return out
}

const pin = (L, emoji, cls) => L.divIcon({ className: 'map-pin ' + cls, html: `<span>${emoji}</span>`, iconSize: [40, 40], iconAnchor: [20, 36] })
const bikeIcon = (L) => L.divIcon({ className: 'map-bike', html: '<span class="bike"><b>🛵</b></span>', iconSize: [46, 46], iconAnchor: [23, 23] })

export default function LiveMap({ shop, home, status, progress = 0, rider = null, onTrip }) {
  const box = useRef(null)
  const map = useRef(null)
  const bike = useRef(null)
  const lines = useRef({ main: null, toShop: null })
  const anim = useRef(null)
  const shown = useRef(null) // where the bike is drawn now
  const [err, setErr] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [route, setRoute] = useState(null) // shop → home along the roads
  const [toShop, setToShop] = useState(null) // rider → shop while going to pick up
  const ok = shop?.lat != null && home?.lat != null
  const A = ok ? [shop.lat, shop.lng] : null, B = ok ? [home.lat, home.lng] : null
  const goingToShop = ['accepted', 'packed'].includes(status)
  const moving = ['picked_up', 'out_for_delivery'].includes(status)
  const live = rider?.lat != null ? [rider.lat, rider.lng] : null
  const path = route || (ok ? [A, B] : null)
  const riderPos = live || (!ok ? null : status === 'delivered' ? B : moving ? pointAlong(path, Math.min(0.95, Math.max(0.05, progress))) : null)

  // map + markers once
  useEffect(() => {
    if (!ok) return
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !box.current || map.current) return
      const m = L.map(box.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
      lines.current.main = L.polyline([A, B], { color: '#3B2A8C', weight: 4, dashArray: '8 8', opacity: 0.7 }).addTo(m)
      L.marker(A, { icon: pin(L, shop.icon || '🏪', 'shop') }).addTo(m).bindTooltip(shop.name)
      L.marker(B, { icon: pin(L, '🏠', 'home') }).addTo(m).bindTooltip('Your location')
      m.fitBounds(L.latLngBounds([A, B]).pad(0.35))
      map.current = m
      setLoaded(true)
    }).catch(() => setErr('Map could not load. The countdown below still works.'))
    return () => {
      dead = true
      cancelAnimationFrame(anim.current)
      if (map.current) { map.current.remove(); map.current = null; bike.current = null; shown.current = null; lines.current = { main: null, toShop: null }; setLoaded(false) }
    }
  }, [ok, shop?.lat, shop?.lng, home?.lat, home?.lng]) // eslint-disable-line react-hooks/exhaustive-deps

  // the real road route, once per order
  useEffect(() => {
    if (!ok) return
    let alive = true
    roadRoute(A, B).then((r) => { if (alive && r) setRoute(r) })
    return () => { alive = false }
  }, [ok, shop?.lat, shop?.lng, home?.lat, home?.lng]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loaded || !route || !lines.current.main) return
    lines.current.main.setLatLngs(route).setStyle({ dashArray: null, weight: 5, opacity: 0.85 })
  }, [loaded, route])

  // rider → shop road (fetched once, when the rider first shows up going to the shop)
  const gotToShop = useRef(false)
  useEffect(() => {
    if (!ok || !goingToShop || !live || gotToShop.current) return
    gotToShop.current = true
    roadRoute(live, A).then((r) => setToShop(r || [live, A]))
  }, [ok, goingToShop, !!live]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const L = window.L
    if (!loaded || !L || !map.current) return
    if (goingToShop && toShop) {
      if (!lines.current.toShop) lines.current.toShop = L.polyline(toShop, { color: '#1565c0', weight: 4, dashArray: '6 8', opacity: 0.8 }).addTo(map.current)
      else lines.current.toShop.setLatLngs(toShop)
    } else if (lines.current.toShop) { lines.current.toShop.remove(); lines.current.toShop = null }
  }, [loaded, toShop, goingToShop])

  // glide the bike to each new position over ~4.5 s and turn it the way it rides
  const fitted = useRef(false)
  const key = riderPos ? riderPos.map((x) => x.toFixed(6)).join(',') : ''
  useEffect(() => {
    const L = window.L
    if (!loaded || !L || !map.current) return
    if (!riderPos) { if (bike.current) { bike.current.remove(); bike.current = null; shown.current = null } return }
    if (!bike.current) {
      bike.current = L.marker(riderPos, { icon: bikeIcon(L), zIndexOffset: 500 }).addTo(map.current)
      shown.current = riderPos
    }
    const from = shown.current || riderPos, to = riderPos
    if (km(from, to) > 0.003) {
      const el = bike.current.getElement()?.querySelector('.bike')
      if (el) el.classList.toggle('east', bearing(from, to) < 180) // 🛵 faces left; flip when riding east
    }
    cancelAnimationFrame(anim.current)
    const t0 = performance.now(), dur = km(from, to) > 2 ? 0 : 4500
    const step = (t) => {
      const f = dur ? Math.min(1, (t - t0) / dur) : 1
      const e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2
      const p = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]
      shown.current = p
      bike.current?.setLatLng(p)
      if (f < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
    if (live && !fitted.current) {
      fitted.current = true
      map.current.fitBounds(L.latLngBounds([A, B, riderPos]).pad(0.25))
    } else if (live && !map.current.getBounds().pad(-0.1).contains(riderPos)) {
      map.current.panTo(riderPos, { animate: true, duration: 1 })
    }
  }, [loaded, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // road distance / minutes left, for the banner
  useEffect(() => {
    if (!onTrip || !ok || !live) return
    const toHome = moving ? leftOnRoute(path, live) : null
    const shopLeg = goingToShop ? (toShop ? leftOnRoute(toShop, live) : km(live, A) * 1.3) : 0
    const total = goingToShop ? shopLeg + pathKm(path) : toHome
    if (total == null) return
    onTrip({
      km: total, mins: Math.max(1, Math.round((total / CITY_KMH) * 60 + (goingToShop ? 4 : 2))),
      atShop: goingToShop && km(live, A) < 0.12, near: moving && km(live, B) < 0.3,
    })
  }, [key, route, toShop, status]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!ok) return null
  return (
    <div className="live-map">
      <div ref={box} className="live-map-box" />
      {loaded && <button type="button" className="map-recenter" aria-label="Show rider and home" onClick={() => {
        const L = window.L; if (!L || !map.current) return
        map.current.fitBounds(L.latLngBounds([A, B, ...(shown.current ? [shown.current] : [])]).pad(0.25))
      }}>◎</button>}
      {err && <small className="muted">{err}</small>}
      {!live && moving && <small className="map-note">Rider position is estimated</small>}
    </div>
  )
}
const pathKm = (p) => p.slice(1).reduce((s, q, i) => s + km(p[i], q), 0)
