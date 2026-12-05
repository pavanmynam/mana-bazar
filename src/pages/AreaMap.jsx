import { useEffect, useRef, useState } from 'react'
import { loadLeaflet } from './LiveMap'

// Map of Area Partner areas (circles / shapes) with shop dots.
//   areas   – saved areas, drawn in purple
//   shops   – [{ id, lat, lng, name, status }] shown as small dots
//   draft   – area being made: { kind: 'circle', center_lat, center_lng, radius_km }
//             or { kind: 'shape', rings } (open shapes are drawn as a line)
//   onPick  – (lat, lng) when the map is tapped (area editor)
const HYD = [17.385, 78.4867]
const DOT = { approved: '#2e7d32', pending: '#ef6c00', rejected: '#c62828', blocked: '#616161' }

export default function AreaMap({ areas = [], shops = [], draft = null, onPick, height = 320 }) {
  const box = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)
  const pick = useRef(onPick)
  const fittedKey = useRef('')
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  pick.current = onPick

  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !box.current || map.current) return
      const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: true }).setView(HYD, 10)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
      m.on('click', (e) => pick.current?.(e.latlng.lat, e.latlng.lng))
      layer.current = L.layerGroup().addTo(m)
      map.current = m
      setReady(true)
    }).catch(() => setErr('Map could not load. Check the internet and reopen this page.'))
    return () => { dead = true; if (map.current) { map.current.remove(); map.current = null; layer.current = null; setReady(false) } }
  }, [])

  useEffect(() => {
    const L = window.L
    if (!ready || !L || !layer.current) return
    const g = layer.current
    g.clearLayers()
    const bounds = []
    const drawArea = (a, style) => {
      if (a.kind === 'circle' && a.center_lat != null) {
        const c = L.circle([a.center_lat, a.center_lng], { radius: a.radius_km * 1000, ...style }).addTo(g)
        if (a.name) c.bindTooltip(a.name)
        bounds.push(c.getBounds())
        L.circleMarker([a.center_lat, a.center_lng], { radius: 3, color: style.color }).addTo(g)
      } else if (a.rings?.length) {
        for (const ring of a.rings) {
          if (ring.length >= 3 && !a.open) {
            const poly = L.polygon(ring, style).addTo(g)
            if (a.name) poly.bindTooltip(a.name)
            bounds.push(poly.getBounds())
          }
          else if (ring.length) {
            ring.forEach((pt) => L.circleMarker(pt, { radius: 4, color: style.color }).addTo(g))
            if (ring.length > 1) bounds.push(L.polyline(ring, style).addTo(g).getBounds())
            else bounds.push(L.latLngBounds([ring[0], ring[0]]))
          }
        }
      }
    }
    areas.forEach((a) => drawArea(a, { color: '#6a1b9a', weight: 2, fillOpacity: 0.12 }))
    if (draft) drawArea(draft, { color: '#ef6c00', weight: 3, dashArray: '6 6', fillOpacity: 0.15 })
    for (const s of shops) {
      if (s.lat == null) continue
      L.circleMarker([s.lat, s.lng], { radius: 4, weight: 1, color: '#fff', fillColor: DOT[s.status] || '#3B2A8C', fillOpacity: 0.95 })
        .bindTooltip(`${s.name}${s.status && s.status !== 'approved' ? ` (${s.status})` : ''}`).addTo(g)
    }
    // Zoom to the areas when they change (not on every shop update).
    const key = JSON.stringify(areas.map((a) => a.id || a.name)) + (draft ? `|${draft.kind}|${draft.name || ''}|${draft.rings?.length || 0}|${draft.center_lat || ''}` : '')
    if (bounds.length && key !== fittedKey.current) {
      fittedKey.current = key
      const all = bounds.reduce((b, x) => b.extend(x), L.latLngBounds(bounds[0].getSouthWest(), bounds[0].getNorthEast()))
      map.current.fitBounds(all.pad(0.1), { maxZoom: 15 })
    }
  }, [ready, areas, shops, draft])

  return (
    <div className="live-map">
      <div ref={box} className="live-map-box" style={{ height }} />
      {err && <small className="muted">{err}</small>}
    </div>
  )
}
