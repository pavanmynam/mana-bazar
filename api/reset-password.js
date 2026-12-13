// POST { idToken, role, password } -> { ok } or { error }
// Self-service "Forgot password". The app sends an SMS OTP through Firebase;
// after the user types the OTP, Firebase gives a short-lived token that proves
// they own the phone number. We check that token with Google, then set the new
// password on the matching Mee Bazar login (mobile + login type).
// Admin: only the Mee Bazar admin mobile numbers (ADMIN_PHONES) can reset —
// the first reset also creates that number's admin login (username = mobile).
// Every reset sends an email to the admin (ADMIN_EMAIL) when RESEND_API_KEY is set.
import { env, json, preflight } from './_lib/server.js'

const ROLES = ['customer', 'owner', 'delivery', 'admin']
const ADMIN_PHONES = (process.env.ADMIN_PHONES || '9666183665,8247366321').split(',').map((x) => x.replace(/\D/g, '').slice(-10)).filter(Boolean)
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'pavan.mynam@gmail.com'
const KIND = { customer: 'Customer / BDM / Area Partner', owner: 'Shop owner', delivery: 'Rider', admin: 'ADMIN' }

// Email to the admin: who changed a password and when. Never blocks the reset.
async function notifyAdmin(role, phone) {
  const key = process.env.RESEND_API_KEY
  if (!key) return
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
  const subject = `${role === 'admin' ? '⚠️ ADMIN ' : ''}Password changed by OTP — ${KIND[role]} ${phone}`
  const text = `Mee Bazar: a password was changed with SMS OTP.\n\nLogin type: ${KIND[role]}\nMobile: ${phone}\nTime: ${when} (IST)\n\nIf this was not expected, block the account in Admin → Users.`
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000)
    await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: ctl.signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'Mee Bazar <onboarding@resend.dev>', to: [ADMIN_EMAIL], subject, text }),
    })
    clearTimeout(t)
  } catch (e) { console.error('admin mail failed', e) }
}

// Admin numbers only: set the password, creating the admin login the first time.
async function resetAdmin(phone, password) {
  const call = () => fetch(`${env.supabaseUrl}/rest/v1/rpc/admin_otp_reset`, {
    method: 'POST',
    headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_phone: phone, p_password: password }),
  }).then(async (r) => ({ ok: r.ok, out: await r.json().catch(() => null) }))
  let r = await call()
  if (r.ok && r.out === 'missing') {
    const c = await fetch(`${env.supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${phone}.admin@users.manabazar.app`, password, email_confirm: true, user_metadata: { name: 'Admin', phone } }),
    })
    if (!c.ok) return 'Could not create the admin login, please try again'
    r = await call()
  }
  if (!r.ok) return r.out?.message || 'Could not reset password, please try again'
  return r.out === 'ok' ? null : 'This number is not a Mee Bazar admin number'
}
const MAX_AGE_MS = 10 * 60 * 1000 // OTP must have been verified in the last 10 minutes

export function OPTIONS() { return preflight() }

export async function POST(request) {
  const firebaseKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || ''
  if (!firebaseKey || !env.serviceKey) return json({ error: 'OTP reset is not set up yet. Please contact support on WhatsApp.' }, 503)

  const body = await request.json().catch(() => ({}))
  const { idToken, role, password } = body || {}
  if (!idToken || !ROLES.includes(role)) return json({ error: 'Invalid request' }, 400)
  if (typeof password !== 'string' || password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400)

  // 1. Ask Google who this OTP token belongs to.
  const look = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseKey)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken }),
  })
  const info = await look.json().catch(() => null)
  const fbUser = info?.users?.[0]
  if (!look.ok || !fbUser?.phoneNumber) return json({ error: 'OTP expired or invalid. Please try again.' }, 401)
  if (Date.now() - Number(fbUser.lastLoginAt || 0) > MAX_AGE_MS) return json({ error: 'OTP expired. Please request a new OTP.' }, 401)

  const m = /^\+91(\d{10})$/.exec(fbUser.phoneNumber)
  if (!m) return json({ error: 'Only Indian (+91) mobile numbers are supported' }, 400)
  if (role === 'admin') {
    if (!ADMIN_PHONES.includes(m[1])) return json({ error: 'This number is not a Mee Bazar admin number' }, 403)
    const err = await resetAdmin(m[1], password)
    if (err) return json({ error: err }, 400)
    await notifyAdmin('admin', m[1])
    return json({ ok: true })
  }

  // 2. Set the new password on every Mee Bazar login of this mobile
  // (customer / BDM / Area Partner, shop owner, rider) that exists — one person,
  // one number. The OTP already proves they own the number, so if the login
  // they asked for doesn't exist but another one does, reset that one and tell
  // them which login to use instead of failing.
  const order = [role, ...['customer', 'owner', 'delivery'].filter((x) => x !== role)]
  const results = await Promise.all(order.map(async (x) => {
    try {
      const r = await fetch(`${env.supabaseUrl}/rest/v1/rpc/reset_password_by_login`, {
        method: 'POST',
        headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_email: `${m[1]}.${x}@users.manabazar.app`, p_password: password }), // same as loginEmail() in src/store.js
      })
      const out = await r.json().catch(() => null)
      return { role: x, ok: r.ok && out === true, error: r.ok ? null : (out?.message || 'Could not reset password, please try again') }
    } catch { return { role: x, ok: false, error: 'Could not reset password, please try again' } }
  }))
  const done = results.filter((x) => x.ok).map((x) => x.role)
  if (!done.length) {
    const failed = results.find((x) => x.role === role)?.error
    if (failed) return json({ error: failed }, 400)
    return json({ error: 'No Mee Bazar account is registered with this mobile number. Please create a new account (Sign up).' }, 404)
  }
  await notifyAdmin(done.includes(role) ? role : done[0], m[1])
  return json({ ok: true, reset: done, missing: done.includes(role) ? null : role })
}
