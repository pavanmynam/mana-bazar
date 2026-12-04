// POST { orderId } -> asks Cashfree whether this order is paid and marks it
// paid in our database. Called by the app right after checkout closes.
// (The webhook does the same as a backup.)
import { cashfree, cashfreeReady, cfOrderId, json, markPaidCashfree, preflight } from './_lib/server.js'

export function OPTIONS() { return preflight() }
export async function POST(request) {
  if (!cashfreeReady()) return json({ error: 'Online payment is not set up yet' }, 503)
  try {
    const { orderId } = await request.json()
    if (!/^[0-9a-f-]{36}$/i.test(String(orderId || ''))) return json({ error: 'Bad order' }, 400)
    const cf = await cashfree(`orders/${cfOrderId(orderId)}`)
    if (cf.order_status !== 'PAID') return json({ paid: false, status: cf.order_status })
    const pays = await cashfree(`orders/${cfOrderId(orderId)}/payments`).catch(() => [])
    const ok = (Array.isArray(pays) ? pays : []).find((p) => p.payment_status === 'SUCCESS')
    await markPaidCashfree(orderId, ok?.cf_payment_id)
    return json({ paid: true })
  } catch (e) {
    console.error('[cashfree-verify]', e)
    return json({ error: 'Could not confirm payment' }, 500)
  }
}
