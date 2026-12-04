// Cashfree -> Mee Bazar. Set this URL in Cashfree Dashboard -> Developers -> Webhooks:
//   https://www.meebazar.shop/api/cashfree-webhook
// Event: payment success. Signature = base64(HMAC-SHA256(timestamp + raw body, client secret)).
import { cashfreeSignatureOk, json, markPaidCashfree, orderIdFromCf } from './_lib/server.js'

export async function POST(request) {
  const raw = await request.text()
  if (!cashfreeSignatureOk(raw, request.headers.get('x-webhook-timestamp'), request.headers.get('x-webhook-signature'))) {
    return json({ error: 'bad signature' }, 400)
  }
  try {
    const evt = JSON.parse(raw)
    const pay = evt.data?.payment
    const orderId = orderIdFromCf(evt.data?.order?.order_id)
    if (/^[0-9a-f-]{36}$/i.test(orderId) && pay?.payment_status === 'SUCCESS') {
      await markPaidCashfree(orderId, pay.cf_payment_id)
    }
    return json({ ok: true })
  } catch (e) {
    console.error('[cashfree-webhook]', e)
    return json({ error: 'error' }, 500) // Cashfree retries on non-2xx
  }
}
