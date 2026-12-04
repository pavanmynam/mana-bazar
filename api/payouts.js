// POST { orderId }      -> send the shop's and rider's shares for one delivered online order
// POST { all: true }    -> (admin) catch up every delivered online order from the last 30 days
// The app calls the first one right after an order is marked delivered.
// Allowed: the admin, or the shop owner / rider of that order. Safe to repeat.
import { currentUser, db, json, razorpayReady, cashfreeReady, preflight } from './_lib/server.js'
import { settleOrder, settleRecent } from './_lib/payouts.js'

export function OPTIONS() { return preflight() }
export async function POST(request) {
  if (!razorpayReady() && !cashfreeReady()) return json({ error: 'Online payment is not set up yet' }, 503)
  const user = await currentUser(request)
  if (!user) return json({ error: 'Please login again' }, 401)
  const body = await request.json().catch(() => ({}))
  const [me] = await db(`profiles?id=eq.${user.id}&select=role,active`)
  const isAdmin = me?.role === 'admin' && me.active !== false
  try {
    if (body.all) {
      if (!isAdmin) return json({ error: 'Admin only' }, 403)
      return json({ results: await settleRecent() })
    }
    const [order] = await db(`orders?id=eq.${encodeURIComponent(body.orderId)}&select=id,shop_id,delivery_partner_id`)
    if (!order) return json({ error: 'Order not found' }, 404)
    if (!isAdmin && order.delivery_partner_id !== user.id) {
      const [shop] = await db(`shops?id=eq.${order.shop_id}&select=owner_id`)
      if (shop?.owner_id !== user.id) return json({ error: 'Not your order' }, 403)
    }
    return json(await settleOrder(order.id))
  } catch (e) {
    console.error('[payouts]', e)
    return json({ error: 'Payout failed: ' + String(e.message || e).slice(0, 200) }, 500)
  }
}
