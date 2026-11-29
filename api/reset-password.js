// POST { idToken, role, password } -> { ok } or { error }
// Self-service "Forgot password". The app sends an SMS OTP through Firebase;
// after the user types the OTP, Firebase gives a short-lived token that proves
// they own the phone number. We check that token with Google, then set the new
// password on the matching Mee Bazar login (mobile + login type).
import { env, json, preflight } from './_lib/server.js'

const ROLES = ['customer', 'owner', 'delivery'] // admin is never reset this way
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
  const email = `${m[1]}.${role}@users.manabazar.app` // same as loginEmail() in src/store.js

  // 2. Set the new password (service role only).
  const r = await fetch(`${env.supabaseUrl}/rest/v1/rpc/reset_password_by_login`, {
    method: 'POST',
    headers: { apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_email: email, p_password: password }),
  })
  const out = await r.json().catch(() => null)
  if (!r.ok) return json({ error: out?.message || 'Could not reset password, please try again' }, 400)
  if (out !== true) {
    const kind = role === 'owner' ? 'shop owner' : role === 'delivery' ? 'delivery partner' : 'customer'
    return json({ error: `No ${kind} account is registered with this mobile number` }, 404)
  }
  return json({ ok: true })
}
