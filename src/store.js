import { useSyncExternalStore } from 'react'
import { supabase, LOGIN_SLOT, fetchWithLimit } from './supabase'
import { logProblem } from './guard'
import { NET_MSG, SAVE_MSG, isNetError, withRetry, limited, newId } from './net'
import { hoursOpen } from './hours'

// Data layer backed by Supabase (real database, shared by every phone).
// Pages read a cached snapshot through useStore(); every write goes to
// Supabase, and real-time updates refresh the cache for everyone.

// Fallback list so the login screen has icons before the database answers.
// The real list (admin can add more) is loaded from the `categories` table.
export let CATEGORIES = [
  { id: 'grocery', name: 'Groceries / Kirana', te: 'కిరాణా', icon: '🛒', color: '#e8f5e9' },
  { id: 'medical', name: 'Medical Shops', te: 'మెడికల్', icon: '💊', color: '#e3f2fd' },
  { id: 'bakery', name: 'Bakery', te: 'బేకరీ', icon: '🎂', color: '#fff3e0' },
  { id: 'electrical', name: 'Electrical', te: 'ఎలక్ట్రికల్', icon: '💡', color: '#fffde7' },
  { id: 'stationery', name: 'Stationery', te: 'స్టేషనరీ', icon: '✏️', color: '#f3e5f5' },
  { id: 'fruits', name: 'Fruits & Veg', te: 'పండ్లు & కూరగాయలు', icon: '🍎', color: '#fce4ec' },
  { id: 'restaurant', name: 'Restaurants', te: 'హోటల్స్', icon: '🍛', color: '#ffebee' },
  { id: 'dairy', name: 'Dairy & Milk', te: 'పాలు', icon: '🥛', color: '#e0f7fa' },
]

export const ORDER_STEPS = ['placed', 'accepted', 'packed', 'out_for_delivery', 'delivered']
export const STATUS_LABEL = {
  placed: 'Order Placed',
  accepted: 'Accepted by Shop',
  packed: 'Packed / Ready',
  picked_up: 'Picked up by Rider',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected by Shop',
}

const CART_KEY = 'manabazar_cart_v2'

// ---------- mapping database rows → the shape the pages use ----------
const num = (v) => (v == null ? v : Number(v))
// pauseAt: from then the shop gets no new orders (Mee Bazar commission due too long).
const shopOpen = (on, hours, pauseAt) => !!on && hoursOpen(hours) && !(pauseAt && pauseAt <= Date.now())
function mapShop(r) {
  return {
    id: r.id, ownerId: r.owner_id, name: r.name, category: r.category_id, address: r.address,
    icon: r.icon, on: r.is_open, hours: r.hours || null, pauseAt: r.orders_pause_at ? Date.parse(r.orders_pause_at) : null, open: shopOpen(r.is_open, r.hours, r.orders_pause_at && Date.parse(r.orders_pause_at)), closedMessage: r.closed_message, status: r.status,
    kycStatus: r.kyc_status, rating: r.rating_count ? Number(r.rating_avg).toFixed(1) : 'New',
    ratingCount: r.rating_count, eta: r.eta_minutes, minOrder: num(r.min_order), phone: r.phone,
    upiId: r.upi_id, upiQr: r.upi_qr || '', lat: r.lat, lng: r.lng, isSample: r.is_sample,
    description: r.description || '', photoUrl: r.photo_url || '', kycDocs: r.kyc_docs || [],
    checklist: r.admin_checklist || {}, phoneVerified: !!r.phone_verified,
    legalName: r.owner_legal_name || '', gst: r.gst_number || '', fssai: r.fssai_number || '',
    drugLicense: r.drug_license_number || '', tradeLicense: r.trade_license_number || '',
    kycNote: r.kyc_note || '', notice: r.notice || '', createdAt: Date.parse(r.created_at),
    onboardedBy: r.onboarded_by || null, bdmEditUntil: r.bdm_edit_until ? Date.parse(r.bdm_edit_until) : null,
    selfDeliveryUntil: r.self_delivery_until ? Date.parse(r.self_delivery_until) : null,
  }
}
function mapProduct(r) {
  return {
    id: r.id, shopId: r.shop_id, name: r.name, description: r.description, price: num(r.price),
    mrp: num(r.mrp ?? r.price), unit: r.unit, emoji: r.emoji, imageUrl: r.image_url, inStock: r.in_stock,
    barcode: r.barcode || '', images: r.images?.length ? r.images : (r.image_url ? [r.image_url] : []),
    type: r.product_type || '', stockQty: r.stock_qty, offer: r.offer_text || '', rxRequired: !!r.rx_required,
  }
}
function mapOrder(r) {
  return {
    id: r.id, code: r.code, customerId: r.customer_id, shopId: r.shop_id, partnerId: r.delivery_partner_id,
    items: (r.items || []).map((i) => ({ productId: i.product_id, name: i.name, price: num(i.price), qty: i.qty, unit: i.unit, emoji: i.emoji, rx: !!i.rx })),
    prescriptionPath: r.prescription_path || null, rejectReason: r.reject_reason || '',
    itemTotal: num(r.item_total), deliveryFee: num(r.delivery_fee), discount: num(r.discount), total: num(r.total),
    payment: String(r.payment_method || '').toUpperCase(), paymentStatus: r.payment_status,
    feeStatus: r.fee_status || 'none', feeReceivedAt: r.fee_received_at ? Date.parse(r.fee_received_at) : null,
    address: r.address, note: r.note, status: r.status, createdAt: Date.parse(r.created_at), lat: r.lat, lng: r.lng,
    deliveredAt: r.delivered_at ? Date.parse(r.delivered_at) : null, selfDelivery: !!r.self_delivery,
    riderPay: r.rider_pay == null ? null : num(r.rider_pay), riderKm: r.rider_km == null ? null : num(r.rider_km), // rider earns ₹/km (shop -> customer)
    // Pay on delivery: items money to the shop's UPI ('upi_claimed' -> shop taps Received = 'confirmed') or 'cash'.
    itemsPay: r.items_pay || null, itemsPayAt: r.items_pay_at ? Date.parse(r.items_pay_at) : null,
    riderPaidAt: r.rider_paid_at ? Date.parse(r.rider_paid_at) : null, riderPayoutRef: r.rider_payout_ref || '',
    history: (r.history || []).map((h) => ({ status: h.status, at: Date.parse(h.at) })),
  }
}
function mapPartner(r) {
  return {
    id: r.id, vehicleType: r.vehicle_type, vehicleNumber: r.vehicle_number || '', license: r.driving_license || '',
    approved: !!r.approved, online: !!r.is_online, lat: r.current_lat, lng: r.current_lng,
    lastSeen: r.last_seen ? Date.parse(r.last_seen) : null, createdAt: Date.parse(r.created_at),
    selfie: r.selfie_path || null, kycDocs: Array.isArray(r.kyc_docs) ? r.kyc_docs : [], upiId: r.upi_id || '',
  }
}

function mapProfile(r, shops) { // shops: Map ownerId -> shop id
  return {
    id: r.id, role: r.role, name: r.name || '', phone: r.phone, address: r.address, active: r.active, lat: r.lat, lng: r.lng,
    shopId: shops.get(r.id),
  }
}

// ---------- cached snapshot ----------
const emptyDb = { users: [], partners: [], shops: [], products: [], orders: [], settings: { deliveryFee: 20, freeDeliveryAbove: 499, deliveryBaseKm: 2, deliveryPerKm: 8, commission: 5, riderPayPerKm: 8, riderPayMin: 25, riderBaseKm: 2 } }
let db = emptyDb
let session = { userId: null, cart: loadCart() }
let ready = false
let loadFailed = false // signed in, but the profile could not be loaded (offline)
let adminExists = true
let state = { db, session, ready, adminExists, loadFailed }
const listeners = new Set()

function loadCart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY)) || null } catch { return null }
}
function emit() {
  try { localStorage.setItem(CART_KEY, JSON.stringify(session.cart)) } catch { /* ignore */ }
  state = { db, session, ready, adminExists, loadFailed }
  listeners.forEach((l) => l())
}

// Shops with timings open and close while the app stays on the screen.
function tickShopHours() {
  let changed = false
  const shops = db.shops.map((s) => {
    const open = shopOpen(s.on, s.hours, s.pauseAt)
    if (open === s.open) return s
    changed = true
    return { ...s, open }
  })
  if (changed) { db = { ...db, shops }; emit() }
}

export function useStore() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => state)
}

function fail(error, fallback = 'Something went wrong, please try again') {
  console.error(error)
  if (error?.code === '23505' && /barcode/.test(error.message || '')) return 'Another product in your shop already has this barcode.'
  if (isNetError(error)) return NET_MSG
  return (error && error.message) || fallback
}
function report(error) {
  if (error) alert(fail(error))
}

// Load everything this user is allowed to see (RLS filters it on the server).
let loading = null
// Supabase returns at most 1000 rows per request, so read products page by
// page — several pages at the same time, so big catalogues load fast.
async function fetchAllProducts() {
  const PAGE = 1000, PARALLEL = 6
  const { count, error: cErr } = await supabase.from('products').select('id', { count: 'estimated', head: true })
  if (cErr) return { data: [], error: cErr }
  const pages = Math.ceil((count || 0) / PAGE) + 1 // +1 in case the estimate is low
  const all = []
  for (let start = 0; start < pages && start < 200; start += PARALLEL) {
    const batch = []
    for (let i = start; i < Math.min(start + PARALLEL, pages); i++) {
      batch.push(supabase.from('products').select('*').order('id').range(i * PAGE, i * PAGE + PAGE - 1))
    }
    const res = await Promise.all(batch)
    for (const r of res) { if (r.error) return { data: all, error: r.error }; all.push(...r.data) }
    if (res[res.length - 1].data.length < PAGE) return { data: all, error: null }
  }
  return { data: all, error: null }
}

// ---------- private shop KYC details ----------
// Shops are read with these columns only. The owner's legal name, licence
// numbers and KYC documents are private: only the shop's owner and admin get
// them, through the shop_private() database function.
export const SHOP_PUBLIC_COLUMNS = 'id, owner_id, name, category_id, address, icon, banner_url, lat, lng, phone, upi_id, upi_qr, ' +
  'is_open, closed_message, status, kyc_status, eta_minutes, min_order, delivery_radius_km, rating_avg, rating_count, ' +
  'prices_confirmed_at, is_sample, created_at, description, photo_url, phone_verified, notice, bdm_edit_until, self_delivery_until, hours, orders_pause_at'
// shops.onboarded_by is not readable directly (selecting it fails the whole
// read); admin and salesmen get it through shop_onboarders().
async function withOnboarders(rows, role) {
  if (!session.userId || !rows?.length || (role !== 'sales' && role !== 'admin')) return rows
  const { data, error } = await supabase.rpc('shop_onboarders', { shop_ids: rows.map((r) => r.id) })
  if (error) { // network blip: keep what we knew, or the BDM's shops would vanish from their screen
    console.warn(error)
    const known = new Map(db.shops.map((s) => [s.id, s.onboardedBy]))
    return rows.map((r) => (known.get(r.id) ? { ...r, onboarded_by: known.get(r.id) } : r))
  }
  const by = new Map((data || []).map((r) => [r.id, r.onboarded_by]))
  return rows.map((r) => (by.has(r.id) ? { ...r, onboarded_by: by.get(r.id) } : r))
}
async function withShopPrivate(rows, role) {
  if (!session.userId || !rows?.length || (role !== 'owner' && role !== 'admin')) return rows
  const ids = (role === 'admin' ? rows : rows.filter((r) => r.owner_id === session.userId)).map((r) => r.id)
  if (!ids.length) return rows
  let { data, error } = await supabase.rpc('shop_private', { shop_ids: ids })
  // Database not updated yet (no shop_private function): read the full rows as before.
  if (error) ({ data, error } = await supabase.from('shops').select('*').in('id', ids))
  if (error) { console.error(error); return rows }
  const byId = new Map((data || []).map((p) => [p.id, p]))
  return rows.map((r) => (byId.has(r.id) ? { ...r, ...byId.get(r.id) } : r))
}

// ---------- public catalogue through Vercel's CDN cache (/api/catalog) ----------
// Works like Next.js ISR for this Vite app: customers and visitors read the
// shop/product list from a copy cached at the edge for 60 seconds instead of
// every phone downloading the whole catalogue from Supabase.
const ROLE_KEY = `meebazar_role_v1_${LOGIN_SLOT}` // each app on the phone (customer / shop / rider…) has its own login
let myRole = (() => { try { return localStorage.getItem(ROLE_KEY) } catch { return null } })()
function rememberRole(role) {
  if (role === myRole) return
  myRole = role
  try { if (role) localStorage.setItem(ROLE_KEY, role); else localStorage.removeItem(ROLE_KEY) } catch { /* ignore */ }
}

async function getCatalog(q = '') {
  const r = await fetchWithLimit(`${apiBase()}/api/catalog${q}`, {}, 12000)
  if (!r.ok) throw new Error('catalog ' + r.status)
  return r.json()
}
async function fetchCatalog() {
  const meta = await getCatalog('')
  if (!Array.isArray(meta.shops)) throw new Error('catalog: bad answer')
  return meta
}

// ---------- products: loaded per shop, never the whole marketplace ----------
// 'all'  = every product this user may see is in db.products (admin, fallback)
// 'some' = only the shops in loadedShops (customers, owners, riders)
let productMode = 'all'
const loadedShops = new Set()
const inflight = new Map() // shopId -> Promise
let area = null // { key, lat, lng } the customer's delivery area
const TILE = 0.025 // same as api/catalog.js
const AREA_MAX_SHOPS = 300

export function isShopLoaded(shopId) { return productMode === 'all' || loadedShops.has(shopId) }

async function fetchProductsOfShops(ids) {
  const PAGE = 1000, all = []
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40)
    for (let start = 0; ; start += PAGE) {
      const { data, error } = await supabase.from('products').select('*').in('shop_id', chunk).order('id').range(start, start + PAGE - 1)
      if (error) return { data: all, error }
      all.push(...data)
      if (data.length < PAGE) break
    }
  }
  return { data: all, error: null }
}

// Put freshly read products of these shops into the cache (replacing their old ones).
function mergeShopProducts(shopIds, rows, at) {
  const ids = new Set(shopIds)
  let mapped = rows.map(mapProduct)
  if (at) mapped = withRecentPatches('products', mapped, at).filter((p) => ids.has(p.shopId))
  db = { ...db, products: [...db.products.filter((p) => !ids.has(p.shopId)), ...mapped] }
  for (const id of ids) loadedShops.add(id)
  emit()
}

async function loadShopsNow(ids) {
  try {
    const answers = await Promise.all(ids.map((id) => getCatalog(`?shop=${id}`)))
    answers.forEach((r, i) => mergeShopProducts([ids[i]], r.products, r.at))
  } catch (e) { // cache unreachable: read Supabase directly
    console.warn('Shop products from cache failed, reading Supabase directly', e)
    const { data, error } = await fetchProductsOfShops(ids)
    if (!error) mergeShopProducts(ids, data, null)
  }
}

// Make sure these shops' products are in the cache (shop page, cart, buy again).
export function ensureShopProducts(shopIds) {
  if (productMode === 'all') return Promise.resolve()
  const want = [...new Set(shopIds)].filter(Boolean)
  const need = want.filter((id) => !loadedShops.has(id) && !inflight.has(id))
  for (let i = 0; i < need.length; i += 6) { // at most 6 requests at a time
    const batch = need.slice(i, i + 6)
    const prev = i ? inflight.get(need[i - 1]) : null
    const job = (prev ? prev.catch(() => {}) : Promise.resolve()).then(() => loadShopsNow(batch))
    for (const id of batch) inflight.set(id, job.finally(() => inflight.delete(id)))
  }
  return Promise.all(want.map((id) => inflight.get(id)).filter(Boolean))
}

// The customer's delivery location: preload the products of nearby shops so
// search works instantly. Call whenever the location changes.
export function setCustomerArea(lat, lng) {
  if (lat == null || lng == null) return
  const key = `${Math.floor(lat / TILE)}_${Math.floor(lng / TILE)}`
  if (area?.key === key) return
  area = { key, lat, lng }
  loadArea()
}
async function loadArea() {
  if (productMode === 'all' || !area) return
  const { key, lat, lng } = area
  try {
    const r = await getCatalog(`?area=${key}`)
    if (area?.key === key) mergeShopProducts(r.shopIds, r.products, r.at)
  } catch (e) { // cache unreachable: nearest shops from the list we have, read directly
    console.warn('Area products from cache failed, reading Supabase directly', e)
    const d = (s) => (s.lat == null ? 1e9 : (s.lat - lat) ** 2 + (s.lng - lng) ** 2)
    const ids = db.shops.filter((s) => s.status === 'approved').sort((a, b) => d(a) - d(b)).slice(0, AREA_MAX_SHOPS).map((s) => s.id)
    const { data, error } = await fetchProductsOfShops(ids)
    if (!error && area?.key === key) mergeShopProducts(ids, data, null)
  }
}

// After a full refresh (e.g. phone was asleep): re-read the products we hold.
function reloadLoadedProducts() {
  if (area) loadArea()
  const others = [...loadedShops].slice(-30)
  for (const id of others) loadedShops.delete(id)
  ensureShopProducts(others)
}

// Live (realtime) changes from the last 15 minutes, so an older cached copy
// never undoes them — e.g. a product that just went out of stock.
const recent = { shops: new Map(), products: new Map() } // id -> { at, row | null (deleted) }
function notePatch(table, id, row) {
  if (recent[table]) recent[table].set(id, { at: Date.now(), row })
}
function withRecentPatches(table, rows, snapshotAt) {
  const patches = recent[table]
  if (!patches.size) return rows
  const byId = new Map(rows.map((r) => [r.id, r]))
  for (const [id, p] of patches) {
    if (Date.now() - p.at > 15 * 60 * 1000) { patches.delete(id); continue }
    if (p.at < snapshotAt - 5000) continue // the cached copy is newer than this change
    if (p.row) byId.set(id, p.row); else byId.delete(id)
  }
  return [...byId.values()]
}

// A refresh that is already running may have started BEFORE the change the
// caller just made (e.g. a new shop right after sign-up). So a caller that
// arrives mid-refresh waits for it and then gets one more, fresh read.
// With almost no internet the reads are tried several times over: after 30 seconds show the
// login (or "try again" when logged in) and let them finish behind it.
setTimeout(() => {
  if (ready) return
  logProblem('load', 'Still opening after 30 s')
  loadFailed = !!session.userId; ready = true; emit()
}, 30000)
let again = null
let patchCount = 0 // realtime patches applied; a refresh that overlaps one re-reads
export async function refresh() {
  if (loading) {
    if (!again) again = loading.catch(() => {}).then(() => { again = null; return refresh() })
    return again
  }
  const patchesAtStart = patchCount
  loading = (async () => {
    const signedIn = !!session.userId
    // Know the role before choosing what to download (one tiny read, once).
    if (signedIn && !myRole) {
      const { data } = await supabase.from('profiles').select('role').eq('id', session.userId).maybeSingle()
      if (data?.role) rememberRole(data.role)
    }
    const role = signedIn ? myRole : null
    // Categories, settings and shops: the original direct Supabase read, still
    // used for shop owners, riders and admin, and as the automatic fallback
    // whenever the cached /api/catalog is unreachable.
    const directMeta = () => Promise.all([
      supabase.from('categories').select('*').eq('active', true).order('sort'),
      supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('shops').select(SHOP_PUBLIC_COLUMNS).order('created_at'),
    ])
    // Products: with thousands of shops a phone must never download every
    // product. Admin (and an unknown role) still gets everything, a shop owner
    // only their own shops, a rider none; customers load nearby shops
    // (setCustomerArea) and any other shop when it is opened (ensureShopProducts).
    const directAll = async () => {
      const [c, f, sh] = await directMeta()
      if (!sh.error) sh.data = await withOnboarders(sh.data, role)
      // Riders and Area Partners never need the product catalogue.
      if (role === 'delivery' || role === 'area_partner') return [c, f, sh, null, null, 'some']
      if (role === 'owner' || role === 'customer' || role === 'sales') {
        // A salesman loads only the shops they onboarded (with their items).
        const own = role === 'owner' ? (sh.data || []).filter((x) => x.owner_id === session.userId).map((x) => x.id)
          : role === 'sales' ? (sh.data || []).filter((x) => x.onboarded_by === session.userId).map((x) => x.id) : []
        return [c, f, sh, own.length ? await fetchProductsOfShops(own) : { data: [] }, null, 'some', own]
      }
      return [c, f, sh, await fetchAllProducts(), null, 'all']
    }
    const useCache = !signedIn || role === 'customer'
    const publicData = useCache
      ? fetchCatalog()
          .then((c) => [{ data: c.categories }, { data: c.settings }, { data: c.shops }, null, c.at, 'some'])
          .catch((e) => { console.warn('Catalog cache unavailable, reading Supabase directly', e); return directAll() })
      : directAll()
    const [[cats, cfg, shops, products, snapshotAt, mode, ownShops], orders, profiles, adm, partners] = await Promise.all([
      publicData,
      signedIn ? supabase.from('orders').select('*').order('created_at', { ascending: false }) : { data: [] },
      signedIn ? supabase.from('profiles').select('*') : { data: [] },
      // A POST, so it has no time limit of its own: never let it hold up the whole app.
      Promise.race([supabase.rpc('admin_exists'), new Promise((r) => setTimeout(() => r({ error: { message: 'slow' } }), 25000))]),
      signedIn ? supabase.from('delivery_partners').select('*') : { data: [] },
    ])
    for (const r of [cats, cfg, shops, products || {}, orders, profiles]) if (r.error) console.error(r.error)
    if (cats.data?.length) {
      CATEGORIES = cats.data.map((c) => ({ id: c.id, name: c.name, te: c.name_te, icon: c.icon, color: c.color, group: c.group_name, kind: c.kind }))
    }
    // If the phone is offline / the network blips, keep what we already had
    // instead of wiping it (wiping the profile made logged-in users look
    // logged out until they reopened the app).
    const meRole = signedIn && !profiles.error ? (profiles.data || []).find((p) => p.id === session.userId)?.role : null
    if (!shops.error && (meRole === 'owner' || meRole === 'admin')) shops.data = await withShopPrivate(shops.data, meRole)
    let mappedShops = shops.error ? db.shops : (shops.data || []).map(mapShop)
    if (snapshotAt) mappedShops = withRecentPatches('shops', mappedShops, snapshotAt) // cached copy can be a minute old
    let mappedProducts
    if (mode === 'all') {
      productMode = 'all'
      loadedShops.clear()
      mappedProducts = products.error ? db.products : (products.data || []).map(mapProduct)
    } else {
      if (productMode === 'all') { loadedShops.clear(); db = { ...db, products: [] } } // switched to partial loading
      productMode = 'some'
      if (products) { // owner: exactly their own shops
        loadedShops.clear()
        for (const id of ownShops || []) loadedShops.add(id)
        mappedProducts = products.error ? db.products : (products.data || []).map(mapProduct)
      } else { // customer / rider: keep what is loaded; it is re-read below
        const live = new Set(mappedShops.map((x) => x.id))
        for (const id of [...loadedShops]) if (!live.has(id)) loadedShops.delete(id)
        mappedProducts = db.products.filter((x) => loadedShops.has(x.shopId))
      }
    }
    const shopOwners = new Map(mappedShops.map((s) => [s.ownerId, s.id]))
    if (signedIn && !profiles.error) {
      const me = (profiles.data || []).find((p) => p.id === session.userId)
      const wasCached = useCache
      rememberRole(me?.role || null)
      // Turned out not to be a customer: read their full view directly next.
      if (wasCached && me && me.role !== 'customer') setTimeout(scheduleRefresh, 0)
    }
    db = {
      shops: mappedShops,
      products: mappedProducts,
      orders: orders.error ? db.orders : (orders.data || []).map(mapOrder),
      users: profiles.error ? db.users : (profiles.data || []).map((p) => mapProfile(p, shopOwners)),
      partners: partners.error ? db.partners : (partners.data || []).map(mapPartner),
      settings: cfg.error ? db.settings : cfg.data
        ? { deliveryFee: num(cfg.data.delivery_fee), freeDeliveryAbove: num(cfg.data.free_delivery_above), commission: num(cfg.data.commission_percent),
            // The delivery fee covers the first deliveryBaseKm; each km after that adds deliveryPerKm.
            deliveryBaseKm: cfg.data.delivery_base_km == null ? 2 : num(cfg.data.delivery_base_km),
            deliveryPerKm: cfg.data.delivery_per_km == null ? 8 : num(cfg.data.delivery_per_km),
            // Shop wallet: while off, commission is only written down and no shop is charged.
            walletOn: cfg.data.wallet_enabled === true, walletFreeDays: num(cfg.data.wallet_free_days ?? 30),
            walletDueLimit: num(cfg.data.wallet_due_limit ?? 1000), walletDueDays: num(cfg.data.wallet_due_days ?? 14), walletBdmSets: cfg.data.wallet_bdm_sets === true,
            // Demo shops stay hidden from customers unless the admin turns them on.
            showDemoShops: cfg.data.show_demo_shops === true,
            // Mee Bazar's own UPI ID: customers pay the delivery fee here.
            companyUpiId: cfg.data.company_upi_id || '',
            // Rider pay: ₹ per km (shop -> customer), with a minimum per order.
            riderPayPerKm: cfg.data.rider_pay_per_km == null ? 8 : num(cfg.data.rider_pay_per_km),
            riderPayMin: cfg.data.rider_pay_min == null ? 25 : num(cfg.data.rider_pay_min),
            riderBaseKm: cfg.data.rider_base_km == null ? 2 : num(cfg.data.rider_base_km),
            maxDeliveryKm: cfg.data.max_delivery_km == null ? 8 : num(cfg.data.max_delivery_km),
            riderHoldDays: cfg.data.rider_hold_days == null ? 3 : num(cfg.data.rider_hold_days) }
        : emptyDb.settings,
    }
    if (!adm.error) adminExists = !!adm.data
    loadFailed = !!(session.userId && profiles.error)
    ready = true
    emit()
    if (!products && productMode === 'some' && role !== 'delivery') reloadLoadedProducts() // in the background
  })()
  try { await loading } catch (e) {
    // Never stay on "Loading…": show the login, or the "try again" screen when logged in.
    console.error(e)
    logProblem('load', e?.message || e)
    if (!ready) { loadFailed = !!session.userId; ready = true; emit() }
  } finally { loading = null }
  // A live change landed while we were reading: our snapshot may have undone it.
  if (patchCount !== patchesAtStart) scheduleRefresh()
}

// Real-time: when an order / shop / product changes anywhere, patch just that
// one row in the cache. (Reloading the whole catalogue on every change made
// every phone download all products again whenever any shop edited one item —
// that is what makes apps hang once there are many shops.)
let channel = null
let refreshTimer = null
function scheduleRefresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(refresh, 300)
}
const MAPPERS = { orders: mapOrder, shops: mapShop, products: mapProduct }
// Realtime messages can leave out big columns that did not change (order
// items, photos…), so for those rows — and always for orders, which must be
// exactly right for tracking — we re-read the row from the database.
const BIG_COLS = { products: ['images', 'description'], shops: ['description'] }
let pending = [] // realtime changes waiting to be applied together
let pendingTimer = null
function queueChange(table, payload) {
  pending.push([table, payload])
  if (!pendingTimer) pendingTimer = setTimeout(applyChanges, 250)
}
async function applyChanges() {
  pendingTimer = null
  const changes = pending
  pending = []
  if (!ready) return scheduleRefresh()
  const upserts = { shops: new Map(), products: new Map(), orders: new Map() }
  const deletes = { shops: new Set(), products: new Set(), orders: new Set() }
  const refetch = { shops: new Set(), products: new Set(), orders: new Set() }
  for (const [table, p] of changes) {
    if (p.eventType === 'DELETE') { if (p.old?.id) deletes[table].add(p.old.id); continue }
    const row = p.new
    if (!row?.id) continue
    if (table === 'products' && !isShopLoaded(row.shop_id)) continue // a shop this phone has not opened
    // Owners/admin/salesmen always re-read shops, so private KYC fields and onboarded_by come along.
    const shopStaff = table === 'shops' && (myRole === 'owner' || myRole === 'admin' || myRole === 'sales')
    if (table === 'orders' || shopStaff || (BIG_COLS[table] || []).some((k) => !(k in row))) refetch[table].add(row.id)
    else upserts[table].set(row.id, MAPPERS[table](row))
  }
  try {
    await Promise.all(Object.keys(refetch).map(async (table) => {
      const ids = [...refetch[table]]
      if (!ids.length) return
      let { data, error } = await supabase.from(table).select(table === 'shops' ? SHOP_PUBLIC_COLUMNS : '*').in('id', ids)
      if (error) throw error
      if (table === 'shops') data = await withOnboarders(await withShopPrivate(data, myRole), myRole)
      const got = new Set()
      for (const r of data) { got.add(r.id); upserts[table].set(r.id, MAPPERS[table](r)) }
      for (const id of ids) if (!got.has(id)) deletes[table].add(id) // no longer visible to this user
    }))
  } catch (e) {
    console.error(e)
    return scheduleRefresh()
  }
  // People on new/changed orders (rider who just accepted, a new customer for
  // a shop owner) must be loaded too, or their name/phone would be missing.
  const knownUsers = new Set(db.users.map((u) => u.id))
  const needUsers = new Set(), needPartners = new Set()
  for (const o of upserts.orders.values()) {
    for (const id of [o.customerId, o.partnerId]) if (id && !knownUsers.has(id)) needUsers.add(id)
    if (o.partnerId && !db.partners.some((x) => x.id === o.partnerId)) needPartners.add(o.partnerId)
  }
  for (const sh of upserts.shops.values()) if (sh.ownerId && !knownUsers.has(sh.ownerId)) needUsers.add(sh.ownerId)
  const [profs, parts] = await Promise.all([
    needUsers.size ? supabase.from('profiles').select('*').in('id', [...needUsers]) : { data: [] },
    needPartners.size ? supabase.from('delivery_partners').select('*').in('id', [...needPartners]) : { data: [] },
  ])
  // Apply to the CURRENT cache (it may have changed while we were reading).
  const next = { ...db }
  for (const table of ['shops', 'products', 'orders']) {
    if (!upserts[table].size && !deletes[table].size) continue
    const byId = new Map(next[table].map((r) => [r.id, r]))
    for (const id of deletes[table]) { byId.delete(id); notePatch(table, id, null) }
    for (const [id, r] of upserts[table]) { byId.set(id, r); notePatch(table, id, r) }
    let rows = [...byId.values()]
    if (table === 'orders') rows = rows.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))
    next[table] = rows
  }
  const shopOf = new Map(next.shops.map((sh) => [sh.ownerId, sh.id]))
  const users = new Map(next.users.map((u) => [u.id, u]))
  for (const r of profs.data || []) users.set(r.id, mapProfile(r, shopOf))
  next.users = [...users.values()].map((u) => (u.shopId === shopOf.get(u.id) ? u : { ...u, shopId: shopOf.get(u.id) }))
  if (parts.data?.length) {
    const ps = new Map(next.partners.map((x) => [x.id, x]))
    for (const r of parts.data) ps.set(r.id, mapPartner(r))
    next.partners = [...ps.values()]
  }
  db = next
  patchCount++
  emit()
}
function subscribe() {
  if (channel) supabase.removeChannel(channel)
  channel = supabase.channel('mana-bazar-live')
  for (const table of ['orders', 'shops', 'products']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => queueChange(table, payload))
  }
  let first = true
  channel.subscribe((status) => {
    // Reconnected after a dropped connection: we may have missed changes, reload once.
    if (status === 'SUBSCRIBED') { if (!first && ready) scheduleRefresh(); first = false }
  })
}

if (typeof window !== 'undefined') {
  // Both of these report the saved login at start-up; load only once for it
  // (loading twice downloaded the whole catalogue twice on every app open).
  let sessionKnown = false
  supabase.auth.getSession().then(({ data }) => {
    const id = data.session?.user?.id || null
    if (sessionKnown && id === session.userId) return
    sessionKnown = true
    session = { ...session, userId: id }
    refresh(); subscribe()
  })
  supabase.auth.onAuthStateChange((_event, s) => {
    if (holdAuth) return // login() is still checking this login (role, blocked, 3-phone limit)
    const id = s?.user?.id || null
    if (id !== session.userId) {
      sessionKnown = true
      if (!id || session.userId) rememberRole(null) // logged out / switched account
      session = { ...session, userId: id }
      emit(); refresh(); subscribe()
    }
  })
  // Phones often sleep the tab; reload fresh data when the user comes back.
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    if (Date.now() - hiddenAt > 60 * 1000) scheduleRefresh() // only after a real break
    checkStillLoggedIn()
  })
  setInterval(checkStillLoggedIn, 5 * 60 * 1000)
  setInterval(tickShopHours, 30 * 1000)
  window.addEventListener('online', scheduleRefresh)
}

// ---------- auth ----------
// Logins use mobile number + password. Supabase Auth needs an email, so we
// build a private one from the number and login type. The same number can
// therefore have a customer login and a shop-owner login.
function loginEmail(id, role) {
  const clean = String(id || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
  return `${clean}.${role}@users.manabazar.app`
}
function checkPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length !== 10) return 'Please enter a valid 10-digit mobile number'
  return null
}
function checkPassword(pw) {
  return !pw || pw.length < 6 ? 'Password must be at least 6 characters' : null
}

// A BDM / Area Partner account is also a customer account (same mobile + password):
// logging in on the customer screen opens the shopping app for them.
const VIEW_KEY = 'mb_view_as'
export const staffAsCustomer = (u) => !!u && (u.role === 'sales' || u.role === 'area_partner') && (() => { try { return localStorage.getItem(VIEW_KEY) === 'customer' } catch { return false } })()
export function setViewAs(v) { try { if (v) localStorage.setItem(VIEW_KEY, v); else localStorage.removeItem(VIEW_KEY) } catch { /* private mode */ } emit() }

// Shop owners often share their login with shop workers: one shop login may be
// open on at most this many phones at the same time.
// Log out this phone only. Supabase's default logs the account out on every phone, so one
// worker or second admin tapping Logout would throw everyone else out.
const signOutHere = () => supabase.auth.signOut({ scope: 'local' })

export const OWNER_MAX_PHONES = 3
let holdAuth = false // true while login() checks a new login, so the app doesn't open early
let pendingLogin = null // { userId, staffShopping } waiting for the "3 phones" answer

export async function login(phone, password, role) {
  if (role !== 'admin') { const bad = checkPhone(phone); if (bad) return bad }
  holdAuth = true
  try {
    // An Area Partner is a customer account the admin upgraded: same mobile + password.
    const { data, error } = await supabase.auth.signInWithPassword({ email: loginEmail(phone, role === 'area_partner' || role === 'sales' ? 'customer' : role), password })
    if (error) return 'Wrong mobile number / password for this login type'
    const { data: prof } = await supabase.from('profiles').select('role, active').eq('id', data.user.id).maybeSingle()
    if (prof && !prof.active) { await signOutHere(); return 'Your account is blocked. Contact admin.' }
    const staffShopping = role === 'customer' && prof && (prof.role === 'sales' || prof.role === 'area_partner')
    if (prof && prof.role !== role && !staffShopping) { await signOutHere(); return 'This account is not a ' + role + ' account' }
    if (role === 'owner') {
      const { data: others, error: e2 } = await supabase.rpc('my_other_sessions')
      if (!e2 && others >= OWNER_MAX_PHONES) {
        pendingLogin = { userId: data.user.id, staffShopping }
        return { phoneLimit: others } // the login screen asks: log out the oldest phone, or cancel
      }
    }
    finishLogin(data.user.id, staffShopping)
    await refresh()
    return null
  } finally {
    if (!pendingLogin) holdAuth = false
  }
}
function finishLogin(userId, staffShopping) {
  setViewAs(staffShopping ? 'customer' : null)
  holdAuth = false
  session = { ...session, userId }
  emit(); subscribe()
}
// "3 phones" answer: yes = log out the least-used other phone(s) and continue here.
export async function continueLoginHere() {
  if (!pendingLogin) return 'Please log in again'
  const { error } = await supabase.rpc('make_room_for_this_phone', { p_keep: OWNER_MAX_PHONES - 1 })
  if (error) return fail(error)
  const p = pendingLogin; pendingLogin = null
  finishLogin(p.userId, p.staffShopping)
  await refresh()
  return null
}
export async function cancelPendingLogin() {
  pendingLogin = null
  await signOutHere()
  holdAuth = false
}
// Shop owner settings: log out every other phone using this shop login (e.g. a worker left).
export async function logoutOtherPhones() {
  const { data, error } = await supabase.rpc('logout_other_sessions')
  return error ? { error: fail(error) } : { ok: true, count: data || 0 }
}
export async function otherPhonesCount() {
  const { data, error } = await supabase.rpc('my_other_sessions')
  return error ? null : data
}
// Another phone took this login's place: log out here too (checked on app open and every 5 min).
let checking = false
async function checkStillLoggedIn() {
  if (checking || !session.userId || document.hidden) return
  checking = true
  try {
    const { data, error } = await supabase.rpc('my_session_alive')
    if (!error && data === false) {
      await logout()
      alert('ఈ ఫోన్‌లో లాగిన్ ముగిసింది. మళ్ళీ లాగిన్ అవ్వండి. (This phone was logged out, please log in again)')
    }
  } finally { checking = false }
}

export async function logout() {
  setViewAs(null)
  await signOutHere()
  session = { userId: null, cart: null }
  db = { ...emptyDb, shops: db.shops, products: db.products, settings: db.settings }
  emit()
}

async function signUp({ phone, password, role, name, address }) {
  const { data, error } = await supabase.auth.signUp({
    email: loginEmail(phone, role === 'admin' ? 'admin' : role),
    password,
    options: { data: { role: role === 'admin' ? 'customer' : role, name, phone, address } },
  })
  if (error) {
    if (/registered|exists/i.test(error.message)) return { error: 'This number is already registered — please login' }
    return { error: fail(error) }
  }
  if (!data.session) return { error: 'Account created but login is pending email confirmation. Ask admin to turn off "Confirm email" in Supabase.' }
  session = { ...session, userId: data.user.id }
  return { user: data.user }
}

export async function registerCustomer({ name, phone, password, address }) {
  const bad = checkPhone(phone) || checkPassword(password)
  if (bad) return bad
  const r = await signUp({ phone, password, role: 'customer', name, address })
  if (r.error) return r.error
  await refresh()
  return null
}

export async function registerOwner({ name, phone, password, shopName, category, address }) {
  const bad = checkPhone(phone) || checkPassword(password)
  if (bad) return bad
  const r = await signUp({ phone, password, role: 'owner', name, address })
  if (r.error) return r.error
  const cat = CATEGORIES.find((c) => c.id === category)
  const { error } = await supabase.from('shops').insert({
    name: shopName, category_id: category, address, phone, icon: cat?.icon || '🏪',
  })
  if (error) return fail(error)
  await refresh()
  return null
}

export async function registerDelivery({ name, phone, password, address, vehicleType, vehicleNumber, license }) {
  const bad = checkPhone(phone) || checkPassword(password)
  if (bad) return bad
  if (!vehicleNumber?.trim()) return 'Please enter your vehicle number'
  const r = await signUp({ phone, password, role: 'delivery', name, address })
  if (r.error) return r.error
  const { error } = await supabase.from('delivery_partners').insert({
    id: session.userId, vehicle_type: vehicleType || 'bike', vehicle_number: vehicleNumber.trim().toUpperCase(),
    driving_license: (license || '').trim().toUpperCase() || null,
  })
  if (error) return fail(error)
  await refresh()
  return null
}

// ---------- delivery partner (rider) ----------
export async function setRiderOnline(online, pos) {
  const row = { is_online: online, last_seen: new Date().toISOString() }
  if (pos) { row.current_lat = pos.lat; row.current_lng = pos.lng }
  const { error } = await supabase.from('delivery_partners').update(row).eq('id', session.userId)
  report(error)
  await refresh()
  return !error
}
// Sent every ~15 s while online; no full reload (keeps the app light).
export async function sendRiderLocation(lat, lng) {
  if (!session.userId) return
  await supabase.from('delivery_partners')
    .update({ current_lat: lat, current_lng: lng, last_seen: new Date().toISOString() })
    .eq('id', session.userId)
}
export async function acceptDelivery(orderId) {
  const { data, error } = await supabase.from('orders').update({ delivery_partner_id: session.userId })
    .eq('id', orderId).is('delivery_partner_id', null).select('id')
  await refresh()
  if (error) return fail(error)
  if (!data?.length) return 'Another rider already took this order'
  notifyStatus(orderId) // customer: "your rider is going to the shop"
  return null
}
// Rider's own selfie + documents (private files: only the rider and admin can open them).
export async function saveRiderKyc(patch) {
  const row = {}
  if ('selfie' in patch) row.selfie_path = patch.selfie
  if ('kycDocs' in patch) row.kyc_docs = patch.kycDocs
  const { error } = await supabase.from('delivery_partners').update(row).eq('id', session.userId)
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true }
}
export async function setPartnerApproved(id, approved) {
  const { error } = await supabase.from('delivery_partners').update({ approved }).eq('id', id)
  report(error)
  await refresh()
}
// Customer tracking: rider's live position for an order (allowed by RLS
// from the moment a rider takes the order until it is delivered).
export async function fetchRiderPosition(partnerId) {
  if (!partnerId) return null
  const { data } = await supabase.from('delivery_partners').select('current_lat, current_lng, last_seen').eq('id', partnerId).maybeSingle()
  if (!data || data.current_lat == null) return null
  const age = Date.now() - Date.parse(data.last_seen || 0)
  return age < 3 * 60000 ? { lat: data.current_lat, lng: data.current_lng } : null
}

// ---------- delivery PIN ----------
// Customer: the 4-digit PIN to give the rider at the door (only the customer
// and admin can read it). null if this order has no PIN.
export async function fetchDeliveryPin(orderId) {
  const { data, error } = await supabase.from('order_pins').select('pin').eq('order_id', orderId).maybeSingle()
  return error ? null : data?.pin || null
}
// Rider: finish the order with the customer's PIN. fee = 'upi' | 'cash' for a
// COD delivery fee. Returns { ok } or { error }.
// ---------- pickup PIN + shop self-delivery ----------
// Shop owner: the 4-digit code to tell the rider at handover (null on old orders).
export async function fetchPickupPin(orderId) {
  const { data, error } = await supabase.rpc('pickup_pin_for', { p_order: orderId })
  return error ? null : data
}
// Rider: picked up from the shop with the shop's PIN. Returns { ok } or { error }.
export async function pickupWithPin(orderId, pin) {
  const { data, error } = await supabase.rpc('pickup_with_pin', { p_order: orderId, p_pin: String(pin || '').trim() })
  if (error) {
    if (/pickup_with_pin|function .* does not exist|PGRST202/i.test(`${error.message} ${error.code}`)) { await setOrderStatus(orderId, 'picked_up'); return { ok: true } }
    return { error: fail(error) }
  }
  if (String(data).startsWith('wrong')) {
    const left = Number(String(data).split(':')[1])
    return { error: left > 0 ? `Wrong pickup PIN. ${left} tries left — ask the shop again.` : 'Too many wrong PINs. Ask the shop to call Mee Bazar.' }
  }
  notifyStatus(orderId) // customer: "on the way"
  await refresh()
  return { ok: true }
}
// Shop owner: deliver this order myself (only while no rider has taken it).
export async function setSelfDelivery(orderId, on) {
  const { error } = await supabase.from('orders').update({ self_delivery: !!on }).eq('id', orderId)
  report(error)
  if (!error && on) notifyStatus(orderId) // customer: "the shop will deliver your order themselves"
  await refresh()
}
// Shop owner: "today I deliver myself" — till midnight (IST), or off.
export async function setShopSelfDeliveryToday(shopId, on) {
  let until = null
  if (on) {
    const ist = new Date(Date.now() + 5.5 * 3600000)
    until = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1) - 5.5 * 3600000).toISOString()
  }
  return updateShop(shopId, { selfDeliveryUntil: until })
}
export async function deliverWithPin(orderId, pin, fee) {
  const { data, error } = await supabase.rpc('deliver_with_pin', { p_order: orderId, p_pin: String(pin || '').trim(), p_fee: fee || null })
  if (error) {
    // Database not updated yet: finish the old way.
    if (/deliver_with_pin|function .* does not exist|PGRST202/i.test(`${error.message} ${error.code}`)) {
      await setOrderStatus(orderId, 'delivered')
      return { ok: true }
    }
    return { error: fail(error) }
  }
  if (String(data).startsWith('wrong')) {
    const left = Number(String(data).split(':')[1] || 0)
    return { error: left > 0 ? `Wrong PIN. ${left} tr${left === 1 ? 'y' : 'ies'} left — ask the customer to check the PIN in their Mee Bazar order.` : 'Wrong PIN. No tries left — message Mee Bazar from this order.' }
  }
  settlePayout(orderId)
  notifyStatus(orderId) // customer: "delivered"
  await refresh()
  return { ok: true }
}

// ---------- delivery fees (go to Mee Bazar, not the shop) ----------
export const FEE_STATUS_LABEL = {
  none: 'Free delivery', online: 'Paid online', upi_claimed: 'Paid to Mee Bazar UPI — check bank',
  due: 'To collect at delivery', cash_with_rider: 'Cash with rider', to_shop: 'Went to shop (old flow)', received: 'Received ✓',
}
// Admin: mark delivery fees as received in Mee Bazar's account.
export async function markFeesReceived(orderIds) {
  if (!orderIds.length) return null
  const { error } = await supabase.from('orders').update({ fee_status: 'received', fee_received_at: new Date().toISOString() }).in('id', orderIds)
  await refresh()
  return error ? fail(error) : null
}

export function reloadData() { return refresh() }

export function hasAdmin() { return adminExists }
export async function createFirstAdmin({ username, password }) {
  if (adminExists) return 'An admin account already exists — please log in instead'
  if (!String(username).trim()) return 'Please choose a username'
  const bad = checkPassword(password)
  if (bad) return bad
  const r = await signUp({ phone: username, password, role: 'admin', name: 'Admin' })
  if (r.error) return r.error
  const { data, error } = await supabase.rpc('claim_first_admin')
  if (error) return fail(error)
  if (!data) { await signOutHere(); return 'An admin account already exists — please log in instead' }
  await refresh()
  return null
}

export async function updateUser(id, patch) {
  const row = {}
  if ('name' in patch) row.name = patch.name
  if ('address' in patch) row.address = patch.address
  if ('active' in patch) row.active = patch.active
  if ('lat' in patch) row.lat = patch.lat
  if ('lng' in patch) row.lng = patch.lng
  const { error } = await supabase.from('profiles').update(row).eq('id', id)
  report(error)
  await refresh()
}

// ---------- shops & products ----------
const SHOP_FIELDS = {
  name: 'name', address: 'address', phone: 'phone', icon: 'icon', category: 'category_id', open: 'is_open',
  eta: 'eta_minutes', upiId: 'upi_id', upiQr: 'upi_qr', status: 'status', kycStatus: 'kyc_status', closedMessage: 'closed_message',
  minOrder: 'min_order', lat: 'lat', lng: 'lng', description: 'description', photoUrl: 'photo_url',
  kycDocs: 'kyc_docs', legalName: 'owner_legal_name', gst: 'gst_number', fssai: 'fssai_number',
  drugLicense: 'drug_license_number', tradeLicense: 'trade_license_number', kycNote: 'kyc_note',
  checklist: 'admin_checklist', phoneVerified: 'phone_verified', notice: 'notice', bdmEditUntil: 'bdm_edit_until', selfDeliveryUntil: 'self_delivery_until', hours: 'hours',
}
export async function updateShop(id, patch) {
  const row = {}
  for (const [k, v] of Object.entries(patch)) if (SHOP_FIELDS[k]) row[SHOP_FIELDS[k]] = v
  if ('upi_id' in row && !row.upi_id) row.upi_id = null
  const { error } = await supabase.from('shops').update(row).eq('id', id)
  report(error)
  // Show the change at once; the full reload runs behind it. (Waiting for the reload
  // made every photo, document and location save take seconds while adding a shop.)
  if (!error) {
    const time = (v) => (v ? Date.parse(v) : null)
    const now = Object.fromEntries(Object.entries(patch).filter(([k]) => SHOP_FIELDS[k] && k !== 'open'))
    if ('open' in patch) now.on = patch.open
    for (const k of ['bdmEditUntil', 'selfDeliveryUntil']) if (k in now) now[k] = time(now[k])
    db = { ...db, shops: db.shops.map((s) => {
      if (s.id !== id) return s
      const n = { ...s, ...now }
      return { ...n, open: shopOpen(n.on, n.hours, n.pauseAt) }
    }) }
    patchCount++ // a reload that started before this save re-reads
    emit()
  }
  refresh()
  return error ? fail(error) : null
}

// Saved rows go on the screen at once; the full reload runs in the background
// (waiting for it made every Save take several seconds on a slow network).
function showSaved(rows) {
  const byId = new Map(db.products.map((p) => [p.id, p]))
  for (const r of rows) byId.set(r.id, mapProduct(r))
  db = { ...db, products: [...byId.values()] }
  patchCount++ // a reload that started before this save re-reads
  emit()
}

// New products get their id on the phone. When a reply is lost on a weak network, the
// same id goes again, so one item can never be added twice. The ids are remembered
// until the server answers, also when the person taps Save again.
const pendingIds = new Map()
function withIds(rows) {
  const seen = {}
  return rows.map((r) => {
    const name = [r.shop_id, r.name.trim().toLowerCase(), r.unit, r.barcode || ''].join('|')
    seen[name] = (seen[name] || 0) + 1
    const key = `${name}|${seen[name]}`
    if (!pendingIds.has(key)) pendingIds.set(key, newId())
    return { key, row: { ...r, id: pendingIds.get(key) } }
  })
}
async function insertProducts(list) {
  const keyed = withIds(list)
  const rows = keyed.map((k) => k.row)
  const ids = rows.map((r) => r.id)
  const r = await withRetry(async () => {
    const first = await limited(supabase.from('products').insert(rows).select('*'))
    if (first.error?.code !== '23505') return first
    // Did an earlier try of these same rows reach the server?
    const there = await limited(supabase.from('products').select('id').in('id', ids))
    if (there.error) return there
    if (!there.data.length) return first // a real clash (barcode)
    const have = new Set(there.data.map((x) => x.id))
    const data = []
    for (const row of rows.filter((x) => have.has(x.id))) {
      const u = await limited(supabase.from('products').update(row).eq('id', row.id).select('*'))
      if (u.error) return u
      data.push(...u.data)
    }
    const missing = rows.filter((x) => !have.has(x.id))
    if (missing.length) {
      const m = await limited(supabase.from('products').insert(missing).select('*'))
      if (m.error) return m
      data.push(...m.data)
    }
    return { data, error: null }
  })
  if (!isNetError(r.error)) keyed.forEach((k) => pendingIds.delete(k.key))
  return { ...r, ids }
}

// quietNet: the caller shows the weak-internet message itself (with a retry button).
export async function saveProduct(p, quietNet = false) {
  const row = {}
  if ('name' in p) row.name = p.name
  if ('price' in p) row.price = p.price
  if ('mrp' in p) row.mrp = p.mrp
  if ('unit' in p) row.unit = p.unit || '1 pc'
  if ('emoji' in p) row.emoji = p.emoji || '📦'
  if ('inStock' in p) row.in_stock = p.inStock
  if ('barcode' in p) row.barcode = (p.barcode || '').trim() || null
  if ('description' in p) row.description = (p.description || '').trim() || null
  if ('type' in p) row.product_type = (p.type || '').trim() || null
  if ('offer' in p) row.offer_text = (p.offer || '').trim() || null
  if ('rxRequired' in p) row.rx_required = !!p.rxRequired
  if ('stockQty' in p) row.stock_qty = p.stockQty === '' || p.stockQty == null ? null : Math.max(0, parseInt(p.stockQty, 10) || 0)
  if ('images' in p) { row.images = (p.images || []).slice(0, 3); row.image_url = row.images[0] || null }
  let error, data, id = p.id
  if (p.id) {
    row.updated_at = new Date().toISOString()
    ;({ data, error } = await withRetry(() => limited(supabase.from('products').update(row).eq('id', p.id).select('*').maybeSingle())))
  } else {
    ;({ data, error } = await insertProducts([{ ...row, shop_id: p.shopId }]))
    data = data?.[0]
    id = data?.id
  }
  if (!error && id && 'cost' in p) {
    const cost = p.cost === '' || p.cost == null ? null : Number(p.cost)
    const r = await withRetry(() => limited(cost == null
      ? supabase.from('product_costs').delete().eq('product_id', id)
      : supabase.from('product_costs').upsert({ product_id: id, cost_price: cost, updated_at: new Date().toISOString() })))
    if (r.error) console.error(r.error)
  }
  const net = isNetError(error)
  if (!(net && quietNet)) report(error)
  if (!error && data) showSaved([data])
  if (!error || net) refresh(); else await refresh()
  return error ? { error: net ? SAVE_MSG : fail(error), net } : { ok: true, id }
}

// The same change for several products of one shop (all sizes of one shoe).
export async function updateProducts(ids, { name, images, price, mrp, offer, description, stockQty, cost }) {
  const row = { updated_at: new Date().toISOString() }
  if (name) row.name = name
  if (images) { row.images = images.slice(0, 3); row.image_url = row.images[0] || null }
  if (price !== undefined) row.price = Number(price)
  if (mrp !== undefined) row.mrp = Number(mrp)
  if (offer !== undefined) row.offer_text = offer.trim() || null
  if (description !== undefined) row.description = description.trim() || null
  if (stockQty !== undefined) row.stock_qty = stockQty === '' || stockQty == null ? null : Math.max(0, parseInt(stockQty, 10) || 0)
  const { data, error } = await supabase.from('products').update(row).in('id', ids).select('*')
  if (!error && Number(cost) > 0) {
    const r = await supabase.from('product_costs').upsert(ids.map((id) => ({ product_id: id, cost_price: Number(cost), updated_at: new Date().toISOString() })))
    if (r.error) console.error(r.error)
  }
  report(error)
  if (data?.length) showSaved(data)
  refresh()
  return error ? { error: fail(error) } : { ok: true, count: data?.length || 0 }
}

// Shoes already in the shop get the new price (and MRP, offer, stock, photo when given).
// rows: [{ id, price, images }]; more: what is the same for all of them.
export async function repriceShoes(rows, { mrp, ...more }) {
  const groups = new Map()
  for (const r of rows) {
    const change = { ...more, price: r.price, mrp: Math.max(Number(mrp) || r.mrp || 0, r.price), ...(r.images.length ? { images: r.images } : {}) }
    const k = JSON.stringify(change)
    groups.set(k, { change, ids: [...(groups.get(k)?.ids || []), r.id] })
  }
  for (const { change, ids } of groups.values()) {
    const r = await updateProducts(ids, change)
    if (r.error) return r
  }
  return { ok: true, count: rows.length }
}

// Many products at once (AI video scan): one insert, one refresh.
// Each item: { name, price, mrp, unit, emoji, type, description, offer, barcode, stockQty, images, cost }
export async function saveProductsBulk(shopId, list) {
  const rows = list.map((p) => ({
    shop_id: shopId, name: p.name, price: p.price, mrp: p.mrp || p.price, unit: p.unit || '1 pc',
    emoji: p.emoji || '📦', product_type: (p.type || '').trim() || null, in_stock: true,
    description: (p.description || '').trim() || null, offer_text: (p.offer || '').trim() || null,
    barcode: (p.barcode || '').trim() || null,
    stock_qty: p.stockQty === '' || p.stockQty == null ? null : Math.max(0, parseInt(p.stockQty, 10) || 0),
    images: (p.images || []).slice(0, 3), image_url: (p.images || [])[0] || null,
  }))
  let error = null
  const saved = []
  const costOf = {}
  for (let i = 0; i < rows.length && !error; i += 200) {
    let data
    let ids
    ;({ data, error, ids } = await insertProducts(rows.slice(i, i + 200)))
    ids.forEach((id, n) => { costOf[id] = Number(list[i + n].cost) })
    saved.push(...(data || []))
  }
  if (!error) {
    const costs = saved.map(({ id }) => ({ id, cost: costOf[id] })).filter((c) => c.cost > 0)
      .map((c) => ({ product_id: c.id, cost_price: c.cost, updated_at: new Date().toISOString() }))
    if (costs.length) {
      const r = await withRetry(() => limited(supabase.from('product_costs').upsert(costs)))
      if (r.error) console.error(r.error)
    }
  }
  // Every caller shows the error itself.
  if (saved.length) showSaved(saved)
  refresh()
  const net = isNetError(error)
  return error ? { error: net ? SAVE_MSG : fail(error), net } : { ok: true, count: rows.length }
}

// ---------- master catalog (Mee Bazar's list of common items per category) ----------
const masterRow = (r) => ({ id: r.id, category: r.category_id, type: r.type || '', name: r.name, unit: r.unit,
  mrp: r.mrp == null ? null : Number(r.mrp), emoji: r.emoji || '📦', image: r.image_url || null, barcode: r.barcode || '',
  sort: r.sort, active: r.active, curated: r.curated !== false })
// The hand-made common items of one category (or every category when categoryId is empty).
// Thousands of imported packs (curated = false) are never downloaded whole — use searchMaster.
export async function fetchMaster(categoryId) {
  const out = []
  for (let start = 0; ; start += 1000) {
    let q = supabase.from('master_products').select('*').eq('curated', true).order('type').order('sort').order('name').range(start, start + 999)
    if (categoryId) q = q.eq('category_id', categoryId)
    const { data, error } = await q
    if (error) { console.error(error); return out }
    out.push(...data.map(masterRow))
    if (data.length < 1000) return out
  }
}
// Shops of these categories also sell each other's packs (a kirana sells biscuits and soap).
const MASTER_GROUPS = {
  grocery: ['grocery', 'supermarket', 'dairy'], supermarket: ['supermarket', 'grocery', 'dairy'],
  dairy: ['dairy', 'grocery'], bakery: ['bakery', 'sweets'], sweets: ['sweets', 'bakery'],
  medical: ['medical', 'supermarket'],
}
export const masterCats = (categoryId) => (categoryId ? MASTER_GROUPS[categoryId] || [categoryId] : null)
// Search the whole catalog (curated + imported) on the server: only the best `limit` rows come back.
export async function searchMaster(categoryId, q, limit = 30) {
  if (String(q || '').trim().length < 2) return []
  const { data, error } = await supabase.rpc('master_search', { p_cats: masterCats(categoryId), p_q: q, p_limit: limit })
  if (error) { console.warn(error); return [] }
  return (data || []).map(masterRow)
}
// Admin: add / edit one master item. Returns { ok } or { error }.
export async function saveMaster(m) {
  const row = { category_id: m.category, type: (m.type || '').trim(), name: (m.name || '').trim(), unit: (m.unit || '').trim() || '1 pc',
    mrp: m.mrp === '' || m.mrp == null ? null : Number(m.mrp), emoji: m.emoji || '📦', image_url: m.image || null,
    barcode: (m.barcode || '').trim() || null, active: m.active !== false }
  if (!row.name) return { error: 'Name is required' }
  const { error } = m.id
    ? await supabase.from('master_products').update(row).eq('id', m.id)
    : await supabase.from('master_products').insert(row)
  if (error) return { error: error.code === '23505' ? 'This item with the same size is already in the list' : fail(error) }
  return { ok: true }
}
export async function deleteMaster(id) {
  const { error } = await supabase.from('master_products').delete().eq('id', id)
  return error ? { error: fail(error) } : { ok: true }
}
// Barcode memory: a pack another shop already saved (name, size, MRP, photo).
export async function lookupMasterBarcode(code) {
  if (!/^\d{8,14}$/.test(code)) return null
  const { data } = await supabase.from('master_products').select('*').eq('barcode', code).limit(1).maybeSingle()
  return data ? masterRow(data) : null
}
// Teach the master list a new barcode (first shop to save it wins; admin can edit).
export async function learnMaster(categoryId, p) {
  if (!p?.barcode || !/^\d{8,14}$/.test(p.barcode)) return
  const { error } = await supabase.rpc('master_learn', {
    p_category: categoryId, p_name: p.name, p_unit: p.unit || '', p_mrp: Number(p.mrp) || null,
    p_barcode: p.barcode, p_image: p.image || null, p_emoji: p.emoji || null, p_type: p.type || null,
  })
  if (error) console.warn(error)
}

// ---------- sales team ----------
// Salesman: create the owner's login + shop in the shop (server). Returns { shopId } or { error }.
// BDM: set a new password for the owner of a shop they onboarded (while they may edit it).
export async function salesResetOwnerPassword(shopId, password) {
  const bad = checkPassword(password)
  if (bad) return bad
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(`${apiBase()}/api/agent?task=sales-owner-password`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ shopId, password }),
    })
    const out = await r.json().catch(() => ({}))
    return r.ok && out.ok ? null : out.error || 'Could not change the password, please try again'
  } catch { return 'Network problem, please try again' }
}
// Admin: let the BDM edit this shop again for `days` days (0 = lock now).
export async function setBdmEdit(shopId, days) {
  return updateShop(shopId, { bdmEditUntil: days ? new Date(Date.now() + days * 86400000).toISOString() : null })
}
export async function onboardShop(form) {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(`${apiBase()}/api/agent?task=onboard-shop`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify(form),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok || !out.shopId) return { error: out.error || 'Could not create the shop. Please try again.' }
    // Show the new shop at once; the full reload runs in the background.
    if (out.shop) {
      db = { ...db, shops: [...db.shops.filter((x) => x.id !== out.shop.id), mapShop(out.shop)] }
      loadedShops.add(out.shop.id)
      emit()
    }
    refresh()
    return { shopId: out.shopId }
  } catch {
    return { error: 'No internet connection. Please try again.' }
  }
}
export async function fetchMySales() {
  const { data, error } = await supabase.from('sales_staff').select('*').eq('id', session.userId).maybeSingle()
  return error ? { error: fail(error) } : { staff: data }
}
// Salesman: today / total orders per onboarded shop. Returns { [shopId]: { today, todayDelivered, total, delivered } }.
export async function fetchSalesShopOrders() {
  const { data, error } = await supabase.rpc('sales_shop_orders')
  if (error) { console.warn(error); return {} }
  const out = {}
  for (const r of data || []) out[r.shop_id] = { today: r.today, todayDelivered: r.today_delivered, total: r.total, delivered: r.delivered }
  return out
}
export async function fetchSalesStaff() {
  const { data, error } = await supabase.from('sales_staff').select('*').order('created_at')
  if (error) console.error(error)
  return data || []
}
export async function adminSetSales(userId, on, target = 0) {
  const { error } = await supabase.rpc('admin_set_sales', { p_user: userId, p_on: on, p_target: Number(target) || 0 })
  await refresh()
  return error ? fail(error) : null
}

// Our own photo (taken in a shop) or one from the internet?
export const isWebPhoto = (url) => /^https:\/\/[a-z]+\.wikimedia\.org\//.test(url || '')
// BDM / admin: their camera photo may take the place of an internet photo in the catalog.
export const isFieldStaff = () => myRole === 'sales' || myRole === 'admin'
// Admin: photographed shop items that the catalog does not have yet.
export async function photoSuggestions() {
  const { data, error } = await supabase.rpc('admin_photo_suggestions')
  if (error) { console.warn(error); return [] }
  return data.map((r) => ({ category: r.category_id, name: r.name, unit: r.unit || '', mrp: r.price == null ? '' : Number(r.price), emoji: r.emoji || '📦', type: r.type || '', image: r.image, shop: r.shop }))
}
export async function skipSuggestion(x) {
  const { error } = await supabase.from('master_skips').upsert({ category_id: x.category, name_key: x.name.trim().toLowerCase() }, { onConflict: 'category_id,name_key', ignoreDuplicates: true })
  return error ? { error: fail(error) } : { ok: true }
}
// A shop's photo fills a master item that has no photo yet (first one wins).
// real = taken by staff just now: it may also replace an internet photo.
export async function offerMasterPhoto(masterId, url, real = false) {
  if (!masterId || !url) return
  const { error } = await supabase.rpc('master_offer_photo', { p_master: masterId, p_url: url, p_real: real })
  if (error) console.warn(error)
}

// Send still photos from the owner's shelf video to the AI; returns { items } or { error }.
export async function scanShelfFrames(frames) {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(`${apiBase()}/api/agent?task=scan-items`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ frames }),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) return { error: out.error || 'AI scan failed. Please try again.' }
    return { items: out.items || [] }
  } catch {
    return { error: 'No internet connection. Please try again.' }
  }
}

// Owner-only buying cost for a shop's products: { [productId]: cost }
export async function fetchCosts(productIds) {
  if (!productIds.length) return {}
  const out = {}
  for (let i = 0; i < productIds.length; i += 200) {
    const { data } = await supabase.from('product_costs').select('product_id, cost_price').in('product_id', productIds.slice(i, i + 200))
    for (const r of data || []) out[r.product_id] = Number(r.cost_price)
  }
  return out
}

// ---------- photos & documents ----------
// Shrinks phone photos (often 4–8 MB) to ~1200px JPEG before upload.
async function shrinkImage(file, max = 1200, quality = 0.82) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality))
    return blob || file
  } catch { return file }
}
// A lost reply: the file may already be there under this same (random) name. That is fine.
async function putFile(bucket, path, body, contentType) {
  return withRetry(async (i) => {
    const r = await supabase.storage.from(bucket).upload(path, body, { contentType, upsert: false })
    return i > 0 && r.error && (String(r.error.statusCode) === '409' || /already exists/i.test(r.error.message || '')) ? { error: null } : r
  })
}
const randomName = (ext) => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`

// Public photo (shop photo, product photos). Returns { url } or { error }.
export async function uploadPhoto(file) {
  if (!session.userId) return { error: 'Please login again' }
  if (file.size > 15 * 1024 * 1024) return { error: 'Photo is too big (max 15 MB)' }
  const body = file.small ? file : await shrinkImage(file) // small: already cut to size on the crop screen
  const path = `${session.userId}/${randomName('jpg')}`
  const { error } = await putFile('product-images', path, body, 'image/jpeg')
  if (error) return { error: fail(error), net: isNetError(error) }
  return { url: supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl }
}

// Private KYC document (only the owner and admin can open it).
// folderId: the shop owner's id when a BDM uploads for the shop (owner and admin can then open it).
export async function uploadKycDoc(file, type, folderId) {
  if (!session.userId) return { error: 'Please login again' }
  if (file.size > 10 * 1024 * 1024) return { error: 'File is too big (max 10 MB)' }
  const isPdf = file.type === 'application/pdf'
  const body = isPdf ? file : await shrinkImage(file, 1600, 0.75) // still easy to read, about half the upload
  const path = `${folderId || session.userId}/${randomName(isPdf ? 'pdf' : 'jpg')}`
  const { error } = await putFile('kyc-docs', path, body, isPdf ? 'application/pdf' : 'image/jpeg')
  if (error) return { error: fail(error) }
  return { doc: { type, path, name: file.name, uploadedAt: new Date().toISOString() } }
}
// Private prescription for a medicine order (only the customer, that shop's owner and admin can open it).
export async function uploadPrescription(file) {
  if (!session.userId) return { error: 'Please login again' }
  if (file.size > 10 * 1024 * 1024) return { error: 'File is too big (max 10 MB)' }
  const isPdf = file.type === 'application/pdf'
  if (!isPdf && !/^image\//.test(file.type)) return { error: 'Please choose a photo or PDF of the prescription' }
  const body = isPdf ? file : await shrinkImage(file, 1800, 0.85)
  const path = `${session.userId}/${randomName(isPdf ? 'pdf' : 'jpg')}`
  const { error } = await putFile('prescriptions', path, body, isPdf ? 'application/pdf' : 'image/jpeg')
  if (error) return { error: fail(error) }
  return { path, name: file.name }
}
export async function prescriptionUrl(path) {
  const { data, error } = await supabase.storage.from('prescriptions').createSignedUrl(path, 600)
  return error ? null : data.signedUrl
}
export async function kycDocUrl(path) {
  const { data, error } = await supabase.storage.from('kyc-docs').createSignedUrl(path, 600)
  return error ? null : data.signedUrl
}
export async function deleteProduct(id) {
  const { error } = await supabase.from('products').delete().eq('id', id)
  report(error)
  await refresh()
}
// Admin: show or hide the demo (sample) shops for customers.
export async function setShowDemoShops(on) {
  const { error } = await supabase.from('settings').update({ show_demo_shops: !!on }).eq('id', 1)
  if (error) return { error: /show_demo_shops/.test(error.message || '') ? 'Run the "24. DEMO SHOPS SWITCH" SQL in Supabase first.' : fail(error) }
  await refresh()
  return { ok: true }
}

export async function updateSettings(patch) {
  const { error } = await supabase.from('settings').update({
    delivery_fee: patch.deliveryFee, free_delivery_above: patch.freeDeliveryAbove, commission_percent: patch.commission,
    delivery_base_km: patch.deliveryBaseKm, delivery_per_km: patch.deliveryPerKm,
  }).eq('id', 1)
  report(error)
  // Saved on its own so the other settings still save on an older database.
  if (patch.riderPayPerKm !== undefined || patch.riderPayMin !== undefined) {
    const r = await supabase.from('settings').update({ rider_pay_per_km: patch.riderPayPerKm, rider_pay_min: patch.riderPayMin, rider_base_km: patch.riderBaseKm, max_delivery_km: patch.maxDeliveryKm, rider_hold_days: patch.riderHoldDays }).eq('id', 1)
    report(r.error)
  }
  if (patch.companyUpiId !== undefined) {
    const upi = String(patch.companyUpiId || '').trim() || null
    const r = await supabase.from('settings').update({ company_upi_id: upi }).eq('id', 1)
    if (r.error) alert(/company_upi_id/.test(r.error.message || '') ? 'Run the "25. LIVE RIDER TRACKING, DELIVERY PIN" SQL in Supabase first.' : fail(r.error))
  }
  await refresh()
}

// ---------- shop wallet (Mee Bazar commission) ----------
// The owner sees their own shop's rows, the admin every shop's (row security).
export async function fetchWallets(shopId) {
  const entries = []
  for (let start = 0; ; start += 1000) {
    let q = supabase.from('wallet_entries').select('*').order('id', { ascending: false }).range(start, start + 999)
    if (shopId) q = q.eq('shop_id', shopId)
    const { data, error } = await q
    if (error) return { error: fail(error) }
    entries.push(...data)
    if (data.length < 1000) break
  }
  let w = supabase.from('shop_wallets').select('*')
  let r = supabase.from('wallet_recharges').select('*').order('created_at', { ascending: false }).limit(200)
  if (shopId) { w = w.eq('shop_id', shopId); r = r.eq('shop_id', shopId) }
  const [ws, rs] = await Promise.all([w, r])
  if (ws.error || rs.error) return { error: fail(ws.error || rs.error) }
  return {
    entries: entries.map((e) => ({ id: e.id, shopId: e.shop_id, kind: e.kind, amount: num(e.amount), orderId: e.order_id, base: num(e.base),
      percent: num(e.percent), commission: num(e.commission) || 0, state: e.state, note: e.note || '', at: Date.parse(e.created_at) })),
    wallets: new Map(ws.data.map((x) => [x.shop_id, { percent: num(x.commission_percent), asked: num(x.asked_percent), askedBy: x.asked_by,
      balance: num(x.balance) }])),
    recharges: rs.data.map((x) => ({ id: x.id, shopId: x.shop_id, amount: num(x.amount), ref: x.ref || '', status: x.status, at: Date.parse(x.created_at) })),
  }
}
async function walletRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  return error ? { error: fail(error) } : { data }
}
export const requestRecharge = (shopId, amount, ref) => walletRpc('wallet_request_recharge', { p_shop: shopId, p_amount: amount, p_ref: ref || null })
export const decideRecharge = (id, ok) => walletRpc('admin_wallet_decide', { p_id: id, p_ok: ok })
export const addToWallet = (shopId, amount, note) => walletRpc('admin_wallet_add', { p_shop: shopId, p_amount: amount, p_note: note || null })
// Admin: the owner sent this order's commission by hand, this much (ok = false undoes it).
export const commissionReceived = (entryId, ok = true, amount = null) => walletRpc('admin_commission_received', { p_entry: entryId, p_ok: ok, p_amount: amount })
export const setShopCommission = (shopId, percent) => walletRpc('admin_set_commission', { p_shop: shopId, p_percent: percent })
// BDM: read (percent = null) or note the % the owner agreed to; admin decides.
export async function saveWalletSettings(p) {
  const { error } = await supabase.from('settings').update({ wallet_enabled: p.walletOn, wallet_free_days: p.walletFreeDays,
    wallet_due_limit: p.walletDueLimit, wallet_due_days: p.walletDueDays, wallet_bdm_sets: p.walletBdmSets }).eq('id', 1)
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true }
}

// ---------- cart (one shop at a time, like Swiggy) ----------
export function addToCart(product, delta) {
  let cart = session.cart
  if (!cart || cart.shopId !== product.shopId) {
    if (cart && cart.items.length && delta > 0 && !confirm('Your cart has items from another shop. Clear it and add this item?')) return
    cart = { shopId: product.shopId, items: [] }
  }
  const items = [...cart.items]
  const i = items.findIndex((x) => x.productId === product.id)
  if (i >= 0) items[i] = { ...items[i], qty: items[i].qty + delta }
  else if (delta > 0) items.push({ productId: product.id, name: product.name, price: product.price, emoji: product.emoji, unit: product.unit, qty: 1 })
  const clean = items.filter((x) => x.qty > 0)
  session = { ...session, cart: clean.length ? { ...cart, items: clean } : null }
  emit()
}
// km = shop -> customer (null when unknown). Same rule as delivery_fee_for in
// supabase/schema.sql: the server refuses the order if the two fees differ.
export function cartTotals(cart, settings, km = null) {
  const itemTotal = cart ? cart.items.reduce((s, x) => s + x.price * x.qty, 0) : 0
  const extraKm = Math.max(Math.round((km || 0) * 100) / 100 - settings.deliveryBaseKm, 0)
  const deliveryFee = !cart || (!extraKm && itemTotal >= settings.freeDeliveryAbove) ? 0
    : extraKm ? Math.round(settings.deliveryFee + extraKm * settings.deliveryPerKm) : settings.deliveryFee
  return { itemTotal, deliveryFee, extraKm, total: itemTotal + deliveryFee }
}

// ---------- online payments (Razorpay) ----------
// The server functions live in /api on Vercel. Inside the Android app the
// page runs on https://localhost, so calls go to the public website.
const apiBase = () => (window.location.hostname === 'localhost' && !window.location.port ? 'https://www.meebazar.shop' : '')

export async function paymentsConfig() {
  try {
    const r = await fetch(`${apiBase()}/api/razorpay-config`)
    return r.ok ? await r.json() : { enabled: false }
  } catch { return { enabled: false } }
}

let checkoutScript = null
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve()
  checkoutScript ||= new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = 'https://checkout.razorpay.com/v1/checkout.js'
    el.onload = resolve
    el.onerror = () => { checkoutScript = null; reject(new Error('Could not load Razorpay')) }
    document.head.appendChild(el)
  })
  return checkoutScript
}

// Admin AI agent: sends the conversation, gets it back with the agent's turn.
// decision: 'approve' | 'reject' answers changes the agent is waiting on.
export async function askAgent(messages, decision) {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(`${apiBase()}/api/agent`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messages, decision }),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) return { error: out.error || `Agent error (${r.status})` }
    if (decision === 'approve') refresh()
    return out
  } catch {
    return { error: 'Network problem, please try again' }
  }
}

// Opens Razorpay checkout for an unpaid order.
// Resolves { ok } | { cancelled } | { error }.
// Cashfree checkout script, loaded only when Cashfree is the chosen gateway.
let cashfreeScript = null
function loadCashfree() {
  if (window.Cashfree) return Promise.resolve()
  cashfreeScript ||= new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = 'https://sdk.cashfree.com/js/v3/cashfree.js'
    el.onload = resolve
    el.onerror = () => { cashfreeScript = null; reject(new Error('Could not load Cashfree')) }
    document.head.appendChild(el)
  })
  return cashfreeScript
}

async function payWithCashfree(orderId) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch(`${apiBase()}/api/cashfree-order`, {
    method: 'POST', headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ orderId }),
  })
  const o = await r.json().catch(() => ({}))
  if (!r.ok) return { error: o.error || 'Could not start payment' }
  await loadCashfree()
  const cf = window.Cashfree({ mode: o.mode === 'sandbox' ? 'sandbox' : 'production' })
  const result = await cf.checkout({ paymentSessionId: o.paymentSessionId, redirectTarget: '_modal' })
  // Whatever the popup says, ask our server (which asks Cashfree) if it is really paid.
  const v = await fetch(`${apiBase()}/api/cashfree-verify`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderId }),
  })
  const j = await v.json().catch(() => ({}))
  await refresh()
  if (v.ok && j.paid) return { ok: true }
  if (result?.error && !result?.paymentDetails) return { cancelled: true }
  return { error: j.error || 'Payment not confirmed yet. If money was taken, it will update in a minute.' }
}

export async function payOnline(orderId) {
  try {
    const cfg = await paymentsConfig()
    if (cfg.gateway === 'cashfree') return await payWithCashfree(orderId)
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    const r = await fetch(`${apiBase()}/api/razorpay-order`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ orderId }),
    })
    const o = await r.json()
    if (!r.ok) return { error: o.error || 'Could not start payment' }
    await loadCheckout()
    return await new Promise((resolve) => {
      const rz = new window.Razorpay({
        key: o.keyId, order_id: o.razorpayOrderId, amount: o.amount, currency: 'INR',
        name: 'Mee Bazar', description: `Order #${o.code}`,
        prefill: { name: o.name, contact: o.phone }, theme: { color: '#3B2A8C' },
        handler: async (resp) => {
          const v = await fetch(`${apiBase()}/api/razorpay-verify`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderId, ...resp }),
          })
          const j = await v.json().catch(() => ({}))
          await refresh()
          resolve(v.ok ? { ok: true } : { error: j.error || 'Payment received but not confirmed yet. It will update in a minute.' })
        },
        modal: { ondismiss: () => resolve({ cancelled: true }) },
      })
      rz.open()
    })
  } catch (e) {
    return { error: fail(e, 'Could not start payment') }
  }
}

// ---------- promo codes ----------
// Preview only — place_order on the server checks the code again and
// calculates the real discount.
export async function availablePromos(shopId) {
  const { data, error } = await supabase.from('promo_codes').select('*').eq('active', true)
  if (error) { console.error(error); return [] }
  const now = Date.now()
  return (data || []).filter((p) => (!p.expires_at || Date.parse(p.expires_at) > now) && (!p.shop_id || p.shop_id === shopId))
}
export async function checkPromo(code, shopId, itemTotal) {
  const c = String(code || '').trim().toUpperCase()
  if (!c) return { error: 'Enter a promo code' }
  const promos = await availablePromos(shopId)
  const p = promos.find((x) => x.code === c)
  if (!p) return { error: 'Invalid or expired promo code' }
  const min = num(p.min_order)
  if (itemTotal < min) return { error: `Add items worth ${money(min - itemTotal)} more to use ${c} (minimum ${money(min)})` }
  let d = p.discount_type === 'flat' ? num(p.value) : Math.round((itemTotal * num(p.value)) / 100)
  if (p.max_discount != null) d = Math.min(d, num(p.max_discount))
  d = Math.min(d, itemTotal)
  return { code: c, discount: d, description: p.description }
}

// ---------- reviews ----------
export async function fetchShopReviews(shopId) {
  const { data, error } = await supabase.from('reviews').select('id, rating, comment, created_at')
    .eq('shop_id', shopId).order('created_at', { ascending: false }).limit(20)
  if (error) { console.error(error); return [] }
  return data || []
}
export async function fetchOrderReview(orderId) {
  const { data } = await supabase.from('reviews').select('id, rating, comment').eq('order_id', orderId).maybeSingle()
  return data || null
}
export async function submitReview({ orderId, shopId, rating, comment }) {
  const { error } = await supabase.from('reviews').insert({
    order_id: orderId, shop_id: shopId, customer_id: session.userId, rating, comment: comment?.trim() || null,
  })
  if (error) return { error: error.code === '23505' ? 'You have already reviewed this order.' : fail(error) }
  await refresh()
  return { ok: true }
}

// ---------- passwords ----------
export async function changeMyPassword(newPassword) {
  if (!newPassword || newPassword.length < 6) return { error: 'Password must be at least 6 characters' }
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  return error ? { error: fail(error) } : { ok: true }
}
export async function adminSetPassword(userId, newPassword) {
  const { error } = await supabase.rpc('admin_set_password', { p_user_id: userId, p_password: newPassword })
  return error ? { error: fail(error) } : { ok: true }
}

// ---------- orders ----------
// The server re-calculates prices, delivery fee and discount, so nobody
// can change the amount from the browser. Returns { id } or { error }.
export async function placeOrder({ address, payment, note, promoCode, lat, lng, prescriptionPath, shownFee }) {
  const cart = session.cart
  if (!cart) return { error: 'Cart is empty' }
  const { data, error } = await supabase.rpc('place_order', {
    p_shop_id: cart.shopId,
    p_items: cart.items.map((i) => ({ product_id: i.productId, qty: i.qty })),
    p_address: address,
    p_lat: lat ?? null,
    p_lng: lng ?? null,
    p_payment_method: String(payment).toLowerCase(),
    p_note: note || null,
    p_promo_code: promoCode || null,
    p_shown_fee: shownFee,
    ...(prescriptionPath ? { p_prescription_path: prescriptionPath } : {}),
  })
  if (error) {
    if (/^Delivery fee for/.test(error.message || '')) refresh() // rates changed: show the new fee in the cart
    return { error: fail(error) }
  }
  pushApi('push-shop', { orderId: data.id }).catch(() => {}) // alert the shop owner's phone
  session = { ...session, cart: null }
  emit()
  await refresh()
  return { id: data.id, code: data.code }
}
// ---------- pay on delivery: 2 payments (items -> shop UPI, delivery fee -> Mee Bazar UPI) ----------
// Rider / shop (self-delivery) at the door: how the items money was paid. 'upi_claimed' alerts the shop.
export async function setItemsPayment(orderId, via) {
  const { error } = await supabase.rpc('set_items_payment', { p_order: orderId, p_via: via })
  if (error) return { error: fail(error) }
  if (via === 'upi_claimed') pushApi('push-items', { orderId }).catch(() => {})
  await refresh()
  return { ok: true }
}
// Shop owner: one click — the items money reached my UPI (or it did not).
export async function shopConfirmItems(orderId, ok) {
  const { error } = await supabase.rpc('shop_confirm_items', { p_order: orderId, p_ok: ok })
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true }
}
// Customer: "I paid" buttons on the payment pending card.
export async function customerPaidItems(orderId) { return setItemsPayment(orderId, 'upi_claimed') }
export async function customerPaidFee(orderId) {
  const { error } = await supabase.rpc('customer_paid_fee', { p_order: orderId })
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true }
}
// Rider pay is held for riderHoldDays after delivery, then Mee Bazar pays it.
export function riderPayState(o, holdDays = 3) {
  if (o.status !== 'delivered' || !o.partnerId || o.riderPay == null) return null
  if (o.riderPaidAt) return 'paid'
  const readyAt = (o.deliveredAt || o.createdAt) + holdDays * 86400000
  return Date.now() >= readyAt ? 'ready' : 'hold'
}
export const riderReadyAt = (o, holdDays = 3) => (o.deliveredAt || o.createdAt) + holdDays * 86400000
export async function adminMarkRiderPaid(orderIds, ref) {
  const { data, error } = await supabase.rpc('admin_mark_rider_paid', { p_orders: orderIds, p_ref: ref || null })
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true, count: data }
}
export async function saveRiderUpi(upi) {
  const v = String(upi || '').trim()
  if (v && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(v)) return { error: 'UPI ID looks like name@bank' }
  const { error } = await supabase.from('delivery_partners').update({ upi_id: v || null }).eq('id', session.userId)
  if (error) return { error: fail(error) }
  await refresh()
  return { ok: true }
}

// ---------- direct UPI (shop gets items money, Mee Bazar gets delivery fee) ----------
// How a UPI order was paid: shopAmount went to the shop's UPI, feeAmount to
// Mee Bazar's UPI (fee_status 'to_shop' / 'none' = everything went to the shop).
export function upiSplit({ total, deliveryFee, feeStatus }) {
  const fee = ['none', 'to_shop'].includes(feeStatus || 'none') ? 0 : deliveryFee
  return { shopAmount: Math.max(0, total - fee), feeAmount: fee }
}
// Shop owner: "the customer's UPI money reached me" / "it did not" (rejects the order).
export async function confirmUpiPayment(id, received) {
  const { error } = await supabase.from('orders').update(received ? { payment_status: 'paid' } : { payment_status: 'failed', status: 'rejected' }).eq('id', id)
  report(error)
  if (!error && !received) notifyStatus(id)
  await refresh()
}
// Shop owner rejects a new order with a reason the customer sees (e.g. prescription not valid).
// Shop owner: cancel an order that can't be completed (any time before delivered).
export async function cancelOrderByShop(id, reason) {
  const { error } = await supabase.from('orders').update({ status: 'cancelled', reject_reason: 'Cancelled by shop: ' + (reason || 'Technical problem') }).eq('id', id)
  report(error)
  if (!error) notifyStatus(id) // customer + rider
  await refresh()
  return error ? { error: fail(error) } : { ok: true }
}
// Rider: can't continue. Before pickup the order goes back to other riders; after pickup it is cancelled.
export async function riderDropOrder(id, reason) {
  const { data, error } = await supabase.rpc('rider_drop_order', { p_order: id, p_reason: reason || '' })
  if (!error) notifyStatus(id) // released: other riders are alerted again; cancelled: customer + shop
  await refresh()
  return error ? { error: fail(error) } : { ok: true, result: data }
}
export async function rejectOrder(id, reason) {
  const { error } = await supabase.from('orders').update({ status: 'rejected', reject_reason: reason || null }).eq('id', id)
  report(error)
  if (!error) notifyStatus(id)
  await refresh()
  return error ? { error: fail(error) } : { ok: true }
}
export async function setOrderStatus(id, status) {
  const { error } = await supabase.from('orders').update({ status }).eq('id', id)
  report(error)
  if (!error && status === 'delivered') settlePayout(id) // don't wait; the daily job retries
  if (!error && ['accepted', 'packed'].includes(status)) notifyRiders(id) // push alert to nearby online riders
  if (!error) notifyStatus(id) // customer: "accepted", "on the way", "delivered"…; shop: customer cancelled
  await refresh()
}

// ---------- Rider push alerts (Web Push) ----------
async function pushApi(task, body) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch(`${apiBase()}/api/agent?task=${task}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${data.session?.access_token || ''}`, 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(out.error || 'push failed')
  return out
}
// Shop accepted/packed an order: the server alerts online riders once (it checks the order itself).
function notifyRiders(orderId) { pushApi('push-order', { orderId }).catch(() => {}) }
// Any order step changed: the server alerts the customer (and shop/rider on a cancel) once per step.
function notifyStatus(orderId) { pushApi('push-status', { orderId }).catch(() => {}) }

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
// Rider, shop owner or customer: allow notifications and register this phone for order alerts.
// Returns 'on' | 'denied' | 'unsupported' | 'error'.
export async function enableRiderPush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm !== 'granted') return 'denied'
    const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'))
    await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      const { publicKey } = await pushApi('push-key')
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) })
    }
    await pushApi('push-subscribe', { subscription: sub.toJSON() })
    return 'on'
  } catch (e) {
    console.error(e)
    return 'error'
  }
}
export const enablePush = enableRiderPush
export const riderPushState = () => (!('Notification' in window) || !('PushManager' in window) ? 'unsupported' : Notification.permission)

// ---------- Razorpay Route payouts ----------
// Asks the server to send the shop's and rider's shares of a delivered online order.
async function payoutsApi(body) {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(`${apiBase()}/api/payouts`, {
      method: 'POST',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const out = await r.json().catch(() => ({}))
    return r.ok ? out : { error: out.error || `Payout error (${r.status})` }
  } catch {
    return { error: 'Network problem, please try again' }
  }
}
export const settlePayout = (orderId) => payoutsApi({ orderId })
export const settleAllPayouts = () => payoutsApi({ all: true })

// Admin: payout records, linked accounts, and the on/off switch.
export async function fetchPayouts() {
  const [p, a, s] = await Promise.all([
    supabase.from('payouts').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('payout_accounts').select('*'),
    supabase.from('settings').select('route_enabled').eq('id', 1).maybeSingle(),
  ])
  const err = p.error || a.error || s.error
  if (err) return { error: /payout|route_enabled/.test(err.message || '') ? 'Payout tables are not in the database yet. Run the "19. RAZORPAY ROUTE PAYOUTS" SQL in Supabase first.' : fail(err) }
  return { payouts: p.data, accounts: a.data, enabled: !!s.data?.route_enabled }
}
// field: 'account_id' (Razorpay Route acc_...) or 'cashfree_vendor_id' (Cashfree Easy Split vendor id).
export async function setPayoutAccount(partyType, partyId, value, field = 'account_id') {
  const v = String(value || '').trim() || null
  if (v && field === 'account_id' && !/^acc_[A-Za-z0-9]+$/.test(v)) return { error: 'Razorpay linked account id looks like acc_XXXXXXXX (Razorpay → Route → Accounts)' }
  if (v && field === 'cashfree_vendor_id' && !/^[A-Za-z0-9_-]{3,50}$/.test(v)) return { error: 'Cashfree vendor id: 3–50 letters, numbers, - or _ (the Vendor ID you set in Cashfree → Easy Split → Vendors)' }
  const { data: cur } = await supabase.from('payout_accounts').select('*').eq('party_type', partyType).eq('party_id', partyId).maybeSingle()
  const next = { ...(cur || {}), party_type: partyType, party_id: partyId, [field]: v, updated_at: new Date().toISOString() }
  if (!next.account_id && !next.cashfree_vendor_id) {
    const { error } = await supabase.from('payout_accounts').delete().eq('party_type', partyType).eq('party_id', partyId)
    return error ? { error: fail(error) } : { ok: true }
  }
  const { error } = await supabase.from('payout_accounts').upsert(next)
  if (error && /cashfree_vendor_id|null value/.test(error.message || '')) return { error: 'Run the "23. CASHFREE" SQL in Supabase first, then try again.' }
  return error ? { error: fail(error) } : { ok: true }
}
// Shop owner: Razorpay payouts for their shop (empty if Route is not set up).
export async function fetchShopPayouts(shopId) {
  const { data, error } = await supabase.from('payouts').select('order_id,amount,status,created_at').eq('party_type', 'shop').eq('party_id', shopId).order('created_at', { ascending: false }).limit(500)
  return error ? { error: fail(error) } : { rows: data || [] }
}
export async function setRouteEnabled(on) {
  const { error } = await supabase.from('settings').update({ route_enabled: !!on }).eq('id', 1)
  return error ? { error: fail(error) } : { ok: true }
}

// ---------- WhatsApp order alert ----------
// No backend/push server exists yet, so this opens a pre-filled WhatsApp
// chat to the shop's number — the customer's one tap sends the alert.
// Once a real backend exists, swap this for a server-triggered WhatsApp
// Business API call so it sends automatically with no tap needed.
export function toWaNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length === 10) return '91' + digits
  return digits
}
export function orderWhatsAppLink(order, shop) {
  const lines = [
    `🛍️ New Mee Bazar order #${order.code || order.id}`,
    ...order.items.map((i) => `• ${i.name}${i.unit ? ` (${i.unit})` : ''} x${i.qty}`),
    `Total: ${money(order.total)} (${order.payment})`,
    `Deliver to: ${order.address}`,
    order.note ? `Note: ${order.note}` : null,
    `Open your Mee Bazar Owner app to accept.`,
  ].filter(Boolean)
  const text = encodeURIComponent(lines.join('\n'))
  return `https://wa.me/${toWaNumber(shop.phone)}?text=${text}`
}

// ---------- UPI QR for checkout ----------
// Builds a standard upi://pay deep link (opens directly in GPay/PhonePe on
// a phone) and a QR image of that same link (for scanning on a laptop,
// or when the buyer is on a different device than their UPI app).
// (the link itself is built in upi.js)
export { upiPayLink } from './upi.js'
// Link a customer opens by scanning a shop's QR poster.
// Inside the Android app the page runs on https://localhost, so QR links always
// point at the public website (which also opens the app's shop page).
export const SITE_URL = 'https://www.meebazar.shop'
export function shopLink(shopId) {
  const origin = window.location.hostname === 'localhost' ? SITE_URL : window.location.origin
  return `${origin}/?shop=${shopId}`
}

export function upiQrImage(upiLink, size = 220) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(upiLink)}`
}

// ---------- distance & delivery time ----------
// Haversine formula — straight-line distance in km between two lat/lng points.
// Real road distance would need a maps/routing API; this is the honest
// approximation a no-backend demo can do on its own.
export function distanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v == null)) return null
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
export const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')
export const timeAgo = (t) => {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  if (h < 24) return h + ' hr ago'
  return new Date(t).toLocaleDateString('en-IN')
}

// ---------- forgot password (SMS OTP) ----------
// `idToken` comes from src/otp.js after the user types the right OTP.
export async function resetPasswordWithOtp({ idToken, role, password }) {
  const bad = checkPassword(password)
  if (bad) return { error: bad }
  try {
    const r = await fetch(`${apiBase()}/api/reset-password`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken, role: role === 'area_partner' || role === 'sales' ? 'customer' : role, password }),
    })
    const out = await r.json().catch(() => ({}))
    // { error } on failure; on success { reset: [logins changed], missing: login asked for but not found }
    return r.ok && out.ok ? { reset: out.reset || [], missing: out.missing || null } : { error: out.error || 'Could not reset password, please try again' }
  } catch {
    return { error: 'Network problem, please try again' }
  }
}

// ---------- help chat (support tickets) ----------
export const ticketCode = (id) => String(id || '').replace(/-/g, '').slice(0, 6).toUpperCase()
export async function createTicket({ orderId, subject, body }) {
  const { data, error } = await supabase.from('support_tickets')
    .insert({ order_id: orderId || null, subject, body }).select('id').single()
  return error ? { error: fail(error) } : { id: data.id }
}
export async function fetchMyTickets() {
  if (!session.userId) return []
  const { data, error } = await supabase.from('support_tickets').select('*').eq('user_id', session.userId).order('created_at', { ascending: false }).limit(50)
  if (error) console.error(error)
  return data || []
}
export async function fetchAllTickets() {
  const { data, error } = await supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(300)
  if (error) console.error(error)
  return data || []
}
export async function replyTicket(id, { reply, status }) {
  const { error } = await supabase.from('support_tickets').update({ admin_reply: reply || null, status }).eq('id', id)
  return error ? fail(error) : null
}

// ---------- CRM (admin only): shop leads + notes / follow-ups ----------
export const LEAD_STAGES = [
  ['new', '🆕 New'], ['contacted', '📞 Contacted'], ['interested', '🤝 Interested'],
  ['signed_up', '✅ Signed up'], ['lost', '❌ Not interested'],
]
export async function fetchCrm() {
  const [leads, notes] = await Promise.all([
    supabase.from('crm_leads').select('*').order('created_at', { ascending: false }).limit(5000),
    supabase.from('crm_notes').select('*').order('created_at', { ascending: false }).limit(5000),
  ])
  const error = leads.error || notes.error
  if (error) {
    console.error(error)
    const missing = error.code === '42P01' || error.code === 'PGRST205' || /crm_/.test(error.message || '')
    return { error: missing ? 'CRM tables not found — run section 22 (CRM) of supabase/schema.sql in the Supabase SQL editor.' : fail(error) }
  }
  return { leads: leads.data || [], notes: notes.data || [] }
}
export async function saveLead(lead) {
  const row = { ...lead, updated_at: new Date().toISOString() }
  const q = lead.id ? supabase.from('crm_leads').update(row).eq('id', lead.id) : supabase.from('crm_leads').insert(row)
  const { error } = await q
  return error ? fail(error) : null
}
export async function deleteLead(id) {
  const { error } = await supabase.from('crm_leads').delete().eq('id', id)
  if (!error) await supabase.from('crm_notes').delete().eq('party_type', 'lead').eq('party_id', id)
  return error ? fail(error) : null
}
export async function addCrmNote({ partyType, partyId, body, followUpOn }) {
  const { error } = await supabase.from('crm_notes')
    .insert({ party_type: partyType, party_id: partyId, body, follow_up_on: followUpOn || null })
  return error ? fail(error) : null
}
export async function setCrmNoteDone(id, done) {
  const { error } = await supabase.from('crm_notes').update({ done }).eq('id', id)
  return error ? fail(error) : null
}

// ---------- Area Partners (partner admin for a district / area) ----------
// Run section 26 of supabase/schema.sql first. The database decides what a
// partner may see (only their area); these helpers just read and write.
const partnerSqlMissing = (e) => /area_partner|partner_area|partner_activity|admin_set_area_partner|partner_review_shop|PGRST20[25]|42P01|42883/i.test(`${e?.message} ${e?.code}`)
const partnerFail = (e) => partnerSqlMissing(e) ? 'Run section 26 (AREA PARTNERS) of supabase/schema.sql in Supabase first.' : fail(e)

// Partner: my own record (target, switches) and my areas.
export async function fetchMyPartner() {
  const [me, areas] = await Promise.all([
    supabase.from('area_partners').select('*').eq('id', session.userId).maybeSingle(),
    supabase.from('partner_areas').select('*').eq('partner_id', session.userId).order('created_at'),
  ])
  const error = me.error || areas.error
  if (error) return { error: partnerFail(error) }
  return { partner: me.data, areas: areas.data || [] }
}
// Admin: every partner, their areas and recent activity.
export async function fetchPartnersAdmin() {
  const [ps, areas, act] = await Promise.all([
    supabase.from('area_partners').select('*').order('created_at'),
    supabase.from('partner_areas').select('*').order('created_at'),
    supabase.from('partner_activity').select('*').order('created_at', { ascending: false }).limit(500),
  ])
  const error = ps.error || areas.error || act.error
  if (error) return { error: partnerFail(error) }
  return { partners: ps.data || [], areas: areas.data || [], activity: act.data || [] }
}
export async function adminSetAreaPartner(userId, on, target = 0) {
  const { error } = await supabase.rpc('admin_set_area_partner', { p_user: userId, p_on: on, p_target: Number(target) || 0 })
  await refresh()
  return error ? partnerFail(error) : null
}
export async function updateAreaPartner(id, patch) {
  const row = {}
  if (patch.target !== undefined) row.target_shops = Math.max(0, Number(patch.target) || 0)
  if (patch.canApprove !== undefined) row.can_approve_shops = !!patch.canApprove
  if (patch.active !== undefined) row.active = !!patch.active
  if (patch.note !== undefined) row.note = patch.note || null
  const { error } = await supabase.from('area_partners').update(row).eq('id', id)
  return error ? partnerFail(error) : null
}
// area: { partner_id, name, kind: 'circle', center_lat, center_lng, radius_km } or { ..., kind: 'shape', rings }
export async function saveArea(area) {
  const { error } = await supabase.from('partner_areas').insert(area)
  return error ? partnerFail(error) : null
}
export async function deleteArea(id) {
  const { error } = await supabase.from('partner_areas').delete().eq('id', id)
  return error ? partnerFail(error) : null
}
// action: 'recommend' | 'approve' | 'reject'
export async function partnerReviewShop(shopId, action, note) {
  const { error } = await supabase.rpc('partner_review_shop', { p_shop: shopId, p_action: action, p_note: note || null })
  if (!error) await refresh()
  return error ? partnerFail(error) : null
}
// KYC details of one shop (owner, admin, or a partner allowed to approve).
export async function fetchShopPrivate(shopId) {
  const { data, error } = await supabase.rpc('shop_private', { shop_ids: [shopId] })
  if (error) return null
  const r = data?.[0]
  return r ? { legalName: r.owner_legal_name || '', gst: r.gst_number || '', fssai: r.fssai_number || '', drugLicense: r.drug_license_number || '',
    tradeLicense: r.trade_license_number || '', kycNote: r.kyc_note || '', kycDocs: r.kyc_docs || [], checklist: r.admin_checklist || {} } : null
}
