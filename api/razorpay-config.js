// GET -> { enabled, gateway, keyId?, cashfreeMode? }.
// The app shows "Pay online" only when enabled, and opens the chosen gateway's checkout.
import { env, json, paymentsReady, preflight } from './_lib/server.js'

export function OPTIONS() { return preflight() }
export function GET() {
  const enabled = paymentsReady()
  if (env.gateway === 'cashfree') return json({ enabled, gateway: 'cashfree', cashfreeMode: env.cfMode })
  return json({ enabled, gateway: 'razorpay', keyId: enabled ? env.keyId : null })
}
