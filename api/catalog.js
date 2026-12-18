// GET /api/catalog              -> { at, categories, settings, shops, productCount, pageSize }
// GET /api/catalog?area=LAT_LNG  -> { at, shopIds, products }  products of the shops around a map tile
// GET /api/catalog?shop=ID       -> { at, products }           one shop's products
// GET /api/catalog?page=N        -> { at, products }           (older app versions: 1000 per page)
//
// With thousands of shops a phone must never download every product. The app
// loads the shops near the customer (?area) and any other shop when opened (?shop).
//
// The public catalogue (what a visitor who is not logged in can see), served
// through Vercel's CDN cache — the same idea as Next.js "Incremental Static
// Regeneration": the answer is kept at the edge for 60 seconds and refreshed
// in the background, so thousands of phones opening the app cost Supabase only
// one read per minute instead of one per phone.
//
// It reads Supabase with the PUBLIC anon key, so row security gives exactly
// the rows a logged-out visitor already sees (approved shops and their
// products). Orders, profiles, riders and payments are never served here.
import { env, json, preflight } from './_lib/server.js'

const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxudXB0c2luZ3llbWJpcmp6anpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3Njg2NDYsImV4cCI6MjExMTM0NDY0Nn0.skZIPHW5wJ8DSOX2BojIpqAI1UOKwpY4t-4zHFrQw5I'
const PAGE = 1000 // Supabase returns at most 1000 rows per request
const CACHE = 'public, s-maxage=60, stale-while-revalidate=600'
// Public shop columns only (same list as SHOP_PUBLIC_COLUMNS in src/store.js):
// KYC details stay private to the owner and admin.
const SHOP_COLS = 'id,owner_id,name,category_id,address,icon,banner_url,lat,lng,phone,upi_id,upi_qr,is_open,closed_message,' +
  'status,kyc_status,eta_minutes,min_order,delivery_radius_km,rating_avg,rating_count,prices_confirmed_at,is_sample,' +
  'created_at,description,photo_url,phone_verified,notice,hours,orders_pause_at'

async function rest(path, headers = {}) {
  const r = await fetch(`${env.supabaseUrl}/rest/v1/${path}`, {
    headers: { apikey: ANON_KEY, authorization: `Bearer ${ANON_KEY}`, ...headers },
  })
  if (!r.ok) throw new Error(`catalog ${r.status}: ${await r.text().catch(() => '')}`)
  return r
}

function cached(body) {
  const res = json(body)
  res.headers.set('cache-control', CACHE)
  return res
}

// Area tiles: 0.025° (~2.8 km). An area answer covers the tile and
// everything within NEAR_KM around it (the app shows shops up to 30 km away,
// see src/far.jsx), nearest shops first, up to AREA_MAX products.
const NEAR_KM = 30
export const TILE = 0.025
const AREA_MAX_PRODUCTS = 6000, AREA_MAX_SHOPS = 300, IDS_PER_QUERY = 40

async function productsOf(ids, stopAt = Infinity) {
  const out = [], done = []
  for (let i = 0; i < ids.length && out.length < stopAt; i += IDS_PER_QUERY) {
    const chunk = ids.slice(i, i + IDS_PER_QUERY)
    for (let start = 0; ; start += PAGE) {
      const r = await rest(`products?select=*&shop_id=in.(${chunk.join(',')})&order=id`,
        { 'range-unit': 'items', range: `${start}-${start + PAGE - 1}` })
      const rows = await r.json()
      out.push(...rows)
      if (rows.length < PAGE) break
    }
    done.push(...chunk)
  }
  return { products: out, shopIds: done }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function OPTIONS() { return preflight() }

export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams
    const shop = params.get('shop')
    if (shop != null) {
      if (!UUID.test(shop)) return json({ error: 'bad shop id' }, 400)
      return cached({ at: Date.now(), ...(await productsOf([shop])) })
    }
    const area = params.get('area')
    if (area != null) {
      const m = /^(-?\d{1,5})_(-?\d{1,5})$/.exec(area)
      if (!m) return json({ error: 'bad area' }, 400)
      const ty = Number(m[1]), tx = Number(m[2])
      const dy = Math.ceil(NEAR_KM / 111 / TILE)
      const dx = Math.ceil(NEAR_KM / (111 * Math.max(Math.cos((ty * TILE * Math.PI) / 180), 0.2)) / TILE)
      const lat0 = ((ty - dy) * TILE).toFixed(4), lat1 = ((ty + dy + 1) * TILE).toFixed(4)
      const lng0 = ((tx - dx) * TILE).toFixed(4), lng1 = ((tx + dx + 1) * TILE).toFixed(4)
      const [near, noCoords] = await Promise.all([
        rest(`shops?select=id,lat,lng&lat=gte.${lat0}&lat=lt.${lat1}&lng=gte.${lng0}&lng=lt.${lng1}`).then((r) => r.json()),
        rest('shops?select=id&or=(lat.is.null,lng.is.null)&limit=50').then((r) => r.json()),
      ])
      const cy = (ty + 0.5) * TILE, cx = (tx + 0.5) * TILE
      const ids = near
        .sort((a, b) => ((a.lat - cy) ** 2 + (a.lng - cx) ** 2) - ((b.lat - cy) ** 2 + (b.lng - cx) ** 2))
        .map((s) => s.id).concat(noCoords.map((s) => s.id)).slice(0, AREA_MAX_SHOPS)
      return cached({ at: Date.now(), ...(await productsOf(ids, AREA_MAX_PRODUCTS)) })
    }
    const page = params.get('page')
    if (page != null) {
      const n = Math.max(0, Math.min(500, parseInt(page, 10) || 0))
      const r = await rest(`products?select=*&order=id`, { 'range-unit': 'items', range: `${n * PAGE}-${n * PAGE + PAGE - 1}` })
      return cached({ at: Date.now(), products: await r.json() })
    }
    const [cats, cfg, shops, count] = await Promise.all([
      rest('categories?select=*&active=eq.true&order=sort').then((r) => r.json()),
      rest('settings?select=*&id=eq.1').then((r) => r.json()),
      rest(`shops?select=${SHOP_COLS}&order=created_at`).then((r) => r.json()),
      rest('products?select=id', { prefer: 'count=estimated', 'range-unit': 'items', range: '0-0' })
        .then((r) => Number((r.headers.get('content-range') || '').split('/')[1]) || 0),
    ])
    return cached({ at: Date.now(), categories: cats, settings: cfg[0] || null, shops, productCount: count, pageSize: PAGE })
  } catch (e) {
    console.error(e)
    // Not cached: the app then falls back to reading Supabase directly.
    return json({ error: 'catalog unavailable' }, 502)
  }
}
