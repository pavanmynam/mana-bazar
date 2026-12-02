// GET /api/catalog            -> { at, categories, settings, shops, productCount, pageSize }
// GET /api/catalog?page=N     -> { at, products }   (1000 products per page)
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
const SHOP_COLS = 'id,owner_id,name,category_id,address,icon,banner_url,lat,lng,phone,upi_id,is_open,closed_message,' +
  'status,kyc_status,eta_minutes,min_order,delivery_radius_km,rating_avg,rating_count,prices_confirmed_at,is_sample,' +
  'created_at,description,photo_url,phone_verified,notice'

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

export function OPTIONS() { return preflight() }

export async function GET(request) {
  try {
    const page = new URL(request.url).searchParams.get('page')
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
