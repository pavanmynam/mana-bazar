// Area Partner areas: shared geometry, same rules as public.point_in_area()
// in supabase/schema.sql (section 26).
//   circle: { kind: 'circle', center_lat, center_lng, radius_km }
//   shape:  { kind: 'shape', rings: [[[lat, lng], ...], ...] }  (a district can be several pieces)

export function distanceKmLL(aLat, aLng, bLat, bLng) {
  const r = (d) => (d * Math.PI) / 180
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

function inRing(ring, lat, lng) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function pointInArea(a, lat, lng) {
  if (lat == null || lng == null || !a) return false
  if (a.kind === 'circle') return distanceKmLL(a.center_lat, a.center_lng, lat, lng) <= a.radius_km
  return (a.rings || []).some((ring) => inRing(ring, lat, lng))
}
export const inAnyArea = (areas, lat, lng) => (areas || []).some((a) => pointInArea(a, lat, lng))

// Douglas–Peucker on [lat, lng] points.
function simplifyRing(pts, tol) {
  if (pts.length <= 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()
    const [ay, ax] = pts[s], [by, bx] = pts[e]
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12
    let max = 0, idx = -1
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs(dy * (pts[i][1] - ax) - dx * (pts[i][0] - ay)) / len
      if (d > max) { max = d; idx = i }
    }
    if (max > tol && idx > 0) { keep[idx] = 1; stack.push([s, idx], [idx, e]) }
  }
  return pts.filter((_, i) => keep[i])
}
// Keep each ring under maxPts points (the database allows 5000 in all).
export function simplifyRings(rings, maxPts = 400) {
  return rings.map((ring) => {
    let tol = 0.0005, out = simplifyRing(ring, tol)
    while (out.length > maxPts && tol < 1) { tol *= 2; out = simplifyRing(ring, tol) }
    return out.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5])
  }).filter((r) => r.length >= 3)
}

// GeoJSON Polygon / MultiPolygon ([lng, lat]) -> outer rings as [lat, lng].
export function geojsonToRings(g) {
  if (!g) return []
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
  return polys.map((p) => (p[0] || []).map(([lng, lat]) => [lat, lng])).filter((r) => r.length >= 3)
}

// Find a district / mandal / city / village boundary on OpenStreetMap.
// Returns [{ name, type, rings, lat, lng }]; places without a boundary are skipped.
export async function searchPlaces(q) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q, format: 'jsonv2', polygon_geojson: '1', polygon_threshold: '0.002', countrycodes: 'in', limit: '8', 'accept-language': 'en',
  })
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error('Map search is busy, please try again in a minute')
  const list = await r.json()
  return list.map((p) => ({
    name: p.display_name, type: p.addresstype || p.type, lat: Number(p.lat), lng: Number(p.lon),
    rings: simplifyRings(geojsonToRings(p.geojson)),
  })).filter((p) => p.rings.length)
}

// Short label for an area.
export function areaSummary(a) {
  if (a.kind === 'circle') return `⭕ ${a.radius_km} km circle`
  const pts = (a.rings || []).reduce((n, r) => n + r.length, 0)
  return `🗺️ shape · ${(a.rings || []).length} part${(a.rings || []).length === 1 ? '' : 's'} · ${pts} points`
}
