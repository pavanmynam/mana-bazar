// Shared helpers for the Razorpay server functions (run on Vercel, never in the browser).
// Secrets come only from Vercel -> Settings -> Environment Variables.
import crypto from 'node:crypto'

export const env = {
  get supabaseUrl() { return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://lnuptsingyembirjzjzr.supabase.co' },
  get serviceKey() { return process.env.SUPABASE_SERVICE_ROLE_KEY || '' },
  get keyId() { return process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID || '' },
  get keySecret() { return process.env.RAZORPAY_KEY_SECRET || '' },
  get webhookSecret() { return process.env.RAZORPAY_WEBHOOK_SECRET || '' },
  // Cashfree (used instead of Razorpay when PAYMENT_GATEWAY=cashfree)
  get gateway() { return (process.env.PAYMENT_GATEWAY || 'razorpay').toLowerCase() === 'cashfree' ? 'cashfree' : 'razorpay' },
  get cfClientId() { return process.env.CASHFREE_CLIENT_ID || '' },
  get cfClientSecret() { return process.env.CASHFREE_CLIENT_SECRET || '' },
  get cfMode() { return (process.env.CASHFREE_ENV || 'production').toLowerCase() === 'sandbox' ? 'sandbox' : 'production' },
}
export const razorpayReady = () => Boolean(env.serviceKey && env.keyId && env.keySecret)
export const cashfreeReady = () => Boolean(env.serviceKey && env.cfClientId && env.cfClientSecret)
// Online payment works when the chosen gateway has its keys.
export const paymentsReady = () => (env.gateway === 'cashfree' ? cashfreeReady() : razorpayReady())

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
}
export function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
}
export const preflight = () => new Response(null, { status: 204, headers: CORS })

// Supabase REST as the server (service role bypasses row security — use carefully).
export async function db(path, { method = 'GET', body, prefer = 'return=representation' } = {}) {
  const r = await fetch(`${env.supabaseUrl}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.serviceKey, authorization: `Bearer ${env.serviceKey}`,
      'content-type': 'application/json', prefer,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`db ${r.status}: ${JSON.stringify(data)}`)
  return data
}

// Who is calling? Checks the user's Supabase login token.
export async function currentUser(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const r = await fetch(`${env.supabaseUrl}/auth/v1/user`, { headers: { apikey: env.serviceKey, authorization: `Bearer ${token}` } })
  if (!r.ok) return null
  return r.json()
}

export function hmac(secret, text) {
  return crypto.createHmac('sha256', secret).update(text).digest('hex')
}
export function sameSig(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

export async function razorpay(path, body) {
  const auth = Buffer.from(`${env.keyId}:${env.keySecret}`).toString('base64')
  const r = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`razorpay ${r.status}: ${data?.error?.description || 'error'}`)
  return data
}

export async function markPaid(orderId, paymentId) {
  const rows = await db(`orders?id=eq.${orderId}&payment_status=neq.paid`, {
    method: 'PATCH', body: { payment_status: 'paid', razorpay_payment_id: paymentId },
  })
  return rows?.[0] || null
}

// ---------- Cashfree ----------
// Our Mee Bazar order id becomes the Cashfree order id, prefixed: mb_<uuid>.
export const cfOrderId = (orderId) => `mb_${orderId}`
export const orderIdFromCf = (cfId) => String(cfId || '').replace(/^mb_/, '')

export async function cashfree(path, { method = 'GET', body } = {}) {
  const base = env.cfMode === 'sandbox' ? 'https://sandbox.cashfree.com/pg' : 'https://api.cashfree.com/pg'
  const r = await fetch(`${base}/${path}`, {
    method,
    headers: {
      'x-client-id': env.cfClientId, 'x-client-secret': env.cfClientSecret,
      'x-api-version': '2023-08-01', 'content-type': 'application/json', accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    const err = new Error(`cashfree ${r.status}: ${data?.message || 'error'}`)
    err.status = r.status; err.code = data?.code; err.data = data
    throw err
  }
  return data
}

// Cashfree webhook check: base64(HMAC-SHA256(timestamp + rawBody, client secret)).
export function cashfreeSignatureOk(rawBody, timestamp, signature) {
  if (!timestamp || !signature || !env.cfClientSecret) return false
  const expected = crypto.createHmac('sha256', env.cfClientSecret).update(String(timestamp) + rawBody).digest('base64')
  return sameSig(expected, signature)
}

// Marks a Cashfree-paid order as paid (same as Razorpay's markPaid, plus which gateway).
export async function markPaidCashfree(orderId, paymentId) {
  const rows = await db(`orders?id=eq.${orderId}&payment_status=neq.paid`, {
    method: 'PATCH', body: { payment_status: 'paid', razorpay_payment_id: paymentId ? `cf_${paymentId}` : null, payment_gateway: 'cashfree' },
  })
  return rows?.[0] || null
}
