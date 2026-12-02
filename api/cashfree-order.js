// POST { orderId } (logged-in customer) -> starts a Cashfree payment for an
// unpaid Mee Bazar order. The amount always comes from our database.
// Returns { paymentSessionId, mode } for the Cashfree checkout in the browser.
import { cashfree, cashfreeReady, cfOrderId, currentUser, db, env, json, preflight } from './_lib/server.js'

export function OPTIONS() { return preflight() }
export async function POST(request) {
  if (!cashfreeReady()) return json({ error: 'Online payment is not set up yet' }, 503)
  try {
    const user = await currentUser(request)
    if (!user) return json({ error: 'Please login again' }, 401)
    const { orderId } = await request.json()
    const [order] = await db(`orders?id=eq.${encodeURIComponent(orderId)}&select=id,code,customer_id,total,payment_method,payment_status,status`)
    if (!order || order.customer_id !== user.id) return json({ error: 'Order not found' }, 404)
    if (order.payment_method !== 'razorpay') return json({ error: 'This order is not an online payment order' }, 400)
    if (order.payment_status === 'paid') return json({ error: 'Already paid' }, 409)
    if (['cancelled', 'rejected'].includes(order.status)) return json({ error: 'This order was cancelled' }, 409)

    const id = cfOrderId(order.id)
    const amount = Math.round(Number(order.total) * 100) / 100
    // Reuse the Cashfree order if the customer already started paying once.
    let cf = await cashfree(`orders/${id}`).catch((e) => (e.status === 404 ? null : Promise.reject(e)))
    if (cf && cf.order_status === 'PAID') return json({ error: 'Already paid' }, 409)
    if (cf && Number(cf.order_amount) !== amount) return json({ error: 'Order amount changed. Please place the order again.' }, 409)
    if (!cf) {
      const [profile] = await db(`profiles?id=eq.${user.id}&select=name,phone`)
      const phone = String(profile?.phone || '').replace(/\D/g, '').slice(-10)
      cf = await cashfree('orders', {
        method: 'POST',
        body: {
          order_id: id, order_amount: amount, order_currency: 'INR',
          customer_details: { customer_id: user.id.replace(/-/g, '').slice(0, 40), customer_phone: phone || '9999999999', customer_name: profile?.name || undefined },
          order_meta: { notify_url: 'https://www.meebazar.shop/api/cashfree-webhook' },
          order_note: `Mee Bazar order ${order.code}`,
          order_tags: { code: String(order.code) },
        },
      })
    }
    await db(`orders?id=eq.${order.id}`, { method: 'PATCH', body: { payment_gateway: 'cashfree' } })
    return json({ paymentSessionId: cf.payment_session_id, mode: env.cfMode, code: order.code })
  } catch (e) {
    console.error('[cashfree-order]', e)
    return json({ error: 'Could not start payment, please try again' }, 500)
  }
}
