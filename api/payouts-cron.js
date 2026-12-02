// Daily safety net (Vercel Cron, see vercel.json): pays out any delivered
// online order whose payout did not go through right after delivery, and
// orders that were waiting for a shop/rider Razorpay account to be linked.
// Vercel sends "Authorization: Bearer <CRON_SECRET>".
import { json, razorpayReady, cashfreeReady } from './_lib/server.js'
import { settleRecent } from './_lib/payouts.js'

export async function GET(request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!razorpayReady() && !cashfreeReady()) return json({ skipped: 'payments not set up' })
  try {
    const results = await settleRecent()
    console.log('[payouts-cron]', JSON.stringify(results))
    return json({ results })
  } catch (e) {
    console.error('[payouts-cron]', e)
    return json({ error: String(e.message || e) }, 500)
  }
}
