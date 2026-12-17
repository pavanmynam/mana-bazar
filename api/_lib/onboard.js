// POST /api/agent?task=onboard-shop  (salesman or admin login required)
// Body: { ownerName, phone, password, shopName, category, address, lat, lng, upi }
// -> { ok, shopId } or { error }
//
// The salesman is in the shop with the owner. This creates the owner's login
// (mobile + the password the OWNER types) and their shop, marked as onboarded
// by this salesman. The shop starts as 'pending' like any new shop; the
// salesman can then add its items for 30 days (database rule sales_can_edit).
import { currentUser, db, env, json } from './server.js'

const clean = (s, max = 120) => String(s ?? '').trim().slice(0, max)

async function authAdmin(path, { method = 'GET', body } = {}) {
  const r = await fetch(`${env.supabaseUrl}/auth/v1/admin/${path}`, {
    method,
    headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => null)
  return { ok: r.ok, status: r.status, data }
}

export async function onboardShop(request) {
  if (!env.serviceKey) return json({ error: 'Server is not set up (SUPABASE_SERVICE_ROLE_KEY missing in Vercel).' }, 503)
  const user = await currentUser(request)
  if (!user) return json({ error: 'Please login again' }, 401)
  const b = await request.json().catch(() => ({}))
  const phone = String(b.phone || '').replace(/\D/g, '').slice(-10)
  const password = String(b.password || '')
  const ownerName = clean(b.ownerName, 80)
  const shopName = clean(b.shopName, 80)
  const category = clean(b.category, 40)
  const address = clean(b.address, 300)
  const upi = /^[\w.-]{2,}@[a-zA-Z][a-zA-Z0-9]+$/.test(clean(b.upi, 80)) ? clean(b.upi, 80) : null
  const upiQr = upi && /^(upi:\/\/pay|000201)/i.test(String(b.upiQr || '').trim()) && String(b.upiQr).length <= 1000 ? String(b.upiQr).trim() : null
  const lat = Number(b.lat), lng = Number(b.lng)
  const photoUrl = /^https:\/\//.test(String(b.photoUrl || '')) ? clean(b.photoUrl, 500) : null
  // KYC files the BDM already uploaded into their own private folder while filling the form.
  const DOC_TYPES = ['owner_id', 'shop_proof', 'fssai', 'drug_licence', 'trade_licence', 'gst', 'other']
  const all = (Array.isArray(b.kycDocs) ? b.kycDocs : []).slice(0, 10)
  const docs = all.filter((d) => d && !d.none && DOC_TYPES.includes(d.type) && typeof d.path === 'string' && d.path.startsWith(user.id + '/') && !d.path.includes('..'))
  // Documents the owner doesn't have ("No"): kept as { type, none: true } so admin sees "not available".
  const noDocs = [...new Set(all.filter((d) => d && d.none && DOC_TYPES.includes(d.type)).map((d) => d.type))]
    .map((type) => ({ type, none: true, name: 'Not available', uploadedAt: new Date().toISOString() }))
  if (phone.length !== 10) return json({ error: 'Enter the owner\'s 10-digit mobile number' }, 400)
  if (password.length < 6) return json({ error: 'Password must be at least 6 characters (owner should type it)' }, 400)
  if (!ownerName || !shopName) return json({ error: 'Owner name and shop name are required' }, 400)
  if (!address) return json({ error: 'Shop address is required' }, 400)
  // All checks together (each database trip costs time; the BDM is waiting in the shop).
  const [[me], [st], [cat]] = await Promise.all([
    db(`profiles?id=eq.${user.id}&select=role,active`),
    db(`sales_staff?id=eq.${user.id}&select=active`),
    db(`categories?id=eq.${encodeURIComponent(category)}&select=id,icon`),
  ])
  if (!me || me.active === false || !['sales', 'admin'].includes(me.role)) return json({ error: 'Only Mee Bazar BDMs can do this' }, 403)
  if (me.role === 'sales' && !st?.active) return json({ error: 'Your BDM access is paused. Please contact Mee Bazar admin.' }, 403)
  if (!cat) return json({ error: 'Choose the shop category' }, 400)

  // 1. Owner login (same email form as loginEmail() in src/store.js)
  const email = `${phone}.owner@users.manabazar.app`
  const made = await authAdmin('users', {
    method: 'POST',
    body: { email, password, email_confirm: true, user_metadata: { role: 'owner', name: ownerName, phone, address } },
  })
  if (!made.ok) {
    const msg = JSON.stringify(made.data || '')
    if (made.status === 422 || /already|exists|registered/i.test(msg)) {
      return json({ error: 'This mobile number already has a shop owner account. The owner can login at meebazar.shop/partner (or use Forgot password).' }, 409)
    }
    return json({ error: 'Could not create the owner login. Please try again.' }, 500)
  }
  const ownerId = made.data?.id || made.data?.user?.id

  // 2. The shop
  try {
    const [shop] = await db('shops', {
      method: 'POST',
      body: {
        owner_id: ownerId, name: shopName, category_id: cat.id, icon: cat.icon || '🏪', address, phone, upi_id: upi, upi_qr: upiQr,
        lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null,
        lng: Number.isFinite(lng) && Math.abs(lng) <= 180 ? lng : null,
        onboarded_by: user.id, photo_url: photoUrl, owner_legal_name: ownerName,
      },
    })
    // Move the KYC files into the owner's folder (owner + admin can open them), all at once.
    if (docs.length || noDocs.length) {
      const moved = await Promise.all(docs.map(async (d) => {
        const dest = `${ownerId}/${d.path.split('/').pop()}`
        const r = await fetch(`${env.supabaseUrl}/storage/v1/object/move`, {
          method: 'POST',
          headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ bucketId: 'kyc-docs', sourceKey: d.path, destinationKey: dest }),
        }).catch(() => null)
        return { type: d.type, path: r?.ok ? dest : d.path, name: clean(d.name, 120), uploadedAt: clean(d.uploadedAt, 40) || new Date().toISOString() }
      }))
      const [upd] = await db(`shops?id=eq.${shop.id}`, { method: 'PATCH', body: { kyc_docs: [...moved, ...noDocs], ...(b.submitKyc ? { kyc_status: 'submitted' } : {}) } })
      if (upd) Object.assign(shop, upd)
    }
    return json({ ok: true, shopId: shop.id, shop })
  } catch (e) {
    console.error('[onboard] shop insert failed', e)
    await authAdmin(`users/${ownerId}`, { method: 'DELETE' }) // don't leave a login without a shop
    return json({ error: 'Could not create the shop. Please try again.' }, 500)
  }
}

// POST /api/agent?task=sales-owner-password  { shopId, password }
// A BDM sets a new password for the owner of a shop they onboarded, only while
// they may still edit that shop (first 30 days, or while admin has unlocked it).
export async function salesOwnerPassword(request) {
  if (!env.serviceKey) return json({ error: 'Server is not set up (SUPABASE_SERVICE_ROLE_KEY missing in Vercel).' }, 503)
  const user = await currentUser(request)
  if (!user) return json({ error: 'Please login again' }, 401)
  const [me] = await db(`profiles?id=eq.${user.id}&select=role,active`)
  if (!me || me.active === false || !['sales', 'admin'].includes(me.role)) return json({ error: 'Only Mee Bazar BDMs can do this' }, 403)
  const b = await request.json().catch(() => ({}))
  const shopId = clean(b.shopId, 40), password = String(b.password || '')
  if (!/^[0-9a-f-]{36}$/i.test(shopId)) return json({ error: 'Bad shop' }, 400)
  if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400)
  const [shop] = await db(`shops?id=eq.${shopId}&select=id,owner_id,onboarded_by,created_at,bdm_edit_until`)
  if (!shop) return json({ error: 'Shop not found' }, 404)
  if (me.role === 'sales') {
    const [st] = await db(`sales_staff?id=eq.${user.id}&select=active`)
    if (!st?.active) return json({ error: 'Your BDM access is paused. Please contact Mee Bazar admin.' }, 403)
    const fresh = Date.now() - Date.parse(shop.created_at) < 30 * 86400000
    const unlocked = shop.bdm_edit_until && Date.parse(shop.bdm_edit_until) > Date.now()
    if (shop.onboarded_by !== user.id) return json({ error: 'You did not onboard this shop' }, 403)
    if (!fresh && !unlocked) return json({ error: 'Editing is locked. Ask Mee Bazar admin to unlock this shop.' }, 403)
  }
  const r = await authAdmin(`users/${shop.owner_id}`, { method: 'PUT', body: { password } })
  if (!r.ok) return json({ error: 'Could not change the password, please try again' }, 500)
  return json({ ok: true })
}
