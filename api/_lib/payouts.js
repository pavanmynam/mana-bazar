// Razorpay Route payouts: when an online-paid order is delivered, send the
// shop owner's share and the rider's pay from that payment to their Razorpay
// Linked Accounts (acc_...). Mee Bazar keeps the rest.
//
//   shop  gets  item total − commission %        (same as the owner's Earnings screen)
//   rider gets  "rider pay per order" from Settings
//   Mee Bazar keeps delivery fee + commission − promo discount − rider pay − Razorpay fee
//
// Safe to call many times for the same order: each (order, shop|rider) pair has
// one row in `payouts`, and only the caller that creates or re-claims that row
// may send money for it. Nothing is sent while settings.route_enabled is off.
import { db, razorpay } from './server.js'

const enc = encodeURIComponent
const paise = (rupees) => Math.round(Number(rupees) * 100)
const rupees = (p) => Math.round(p) / 100
const now = () => new Date().toISOString()

// What each side should get for one order, in paise.
export function splitOrder(order, settings) {
  const items = paise(order.item_total)
  const commission = Math.round((items * Number(settings.commission_percent || 0)) / 100)
  const shop = items - commission
  const rider = order.delivery_partner_id ? paise(settings.partner_pay_per_order || 0) : 0
  return { shop, rider, total: paise(order.total), commission }
}

// Take the payout row for this order+party so no one else sends it at the same time.
// Returns the row to work on, or null if it is already sent / being sent.
async function claim(orderId, partyType, partyId, amount) {
  const created = await db('payouts?on_conflict=order_id,party_type', {
    method: 'POST',
    body: [{ order_id: orderId, party_type: partyType, party_id: partyId, amount: rupees(amount), status: 'processing' }],
    prefer: 'return=representation,resolution=ignore-duplicates',
  })
  if (created?.length) return created[0]
  // Already there: retry only if it failed earlier or was waiting for an account.
  const retried = await db(`payouts?order_id=eq.${orderId}&party_type=eq.${partyType}&status=in.(failed,waiting_account)`, {
    method: 'PATCH', body: { status: 'processing', error: null, amount: rupees(amount), party_id: partyId, updated_at: now() },
  })
  return retried?.[0] || null
}

const finish = (row, fields) => db(`payouts?id=eq.${row.id}`, { method: 'PATCH', body: { ...fields, updated_at: now() } })

// Settle one order. Returns a short report; never throws for normal problems.
export async function settleOrder(orderId) {
  const [settings] = await db('settings?id=eq.1&select=commission_percent,partner_pay_per_order,route_enabled')
  if (!settings?.route_enabled) return { order_id: orderId, skipped: 'Route payouts are switched off in Settings' }

  const [order] = await db(`orders?id=eq.${enc(orderId)}&select=id,code,status,payment_method,payment_status,razorpay_payment_id,item_total,total,shop_id,delivery_partner_id`)
  if (!order) return { order_id: orderId, skipped: 'Order not found' }
  if (order.status !== 'delivered') return { order: order.code, skipped: 'Order is not delivered yet' }
  if (order.payment_method !== 'razorpay' || order.payment_status !== 'paid') return { order: order.code, skipped: 'Not an online-paid order (cash orders are settled by hand)' }
  if (!order.razorpay_payment_id) return { order: order.code, skipped: 'No Razorpay payment id on this order' }

  const split = splitOrder(order, settings)
  const parties = [{ type: 'shop', id: order.shop_id, amount: split.shop }]
  if (order.delivery_partner_id && split.rider > 0) parties.push({ type: 'rider', id: order.delivery_partner_id, amount: split.rider })

  const sentBefore = await db(`payouts?order_id=eq.${order.id}&status=eq.sent&select=party_type,amount`)
  const alreadySent = sentBefore.reduce((s, r) => s + paise(r.amount), 0)
  const todo = parties.filter((p) => !sentBefore.some((r) => r.party_type === p.type))
  if (!todo.length) return { order: order.code, skipped: 'Already paid out' }

  // Route only lets us pass on what is left after Razorpay's fee and tax.
  const payment = await razorpay(`payments/${order.razorpay_payment_id}`)
  if (payment.status !== 'captured') return { order: order.code, skipped: `Payment is ${payment.status}, not captured` }
  const available = Number(payment.amount) - Number(payment.fee || 0) - Number(payment.tax || 0) - alreadySent
  const needed = todo.reduce((s, p) => s + p.amount, 0)

  const accounts = await db(`payout_accounts?select=party_type,party_id,account_id&or=(${parties.map((p) => `and(party_type.eq.${p.type},party_id.eq.${p.id})`).join(',')})`)
  const report = { order: order.code, results: [] }

  for (const p of todo) {
    const row = await claim(order.id, p.type, p.id, p.amount)
    if (!row) { report.results.push({ party: p.type, status: 'already in progress or sent' }); continue }
    const acc = accounts.find((a) => a.party_type === p.type && a.party_id === p.id)?.account_id
    if (!acc) {
      await finish(row, { status: 'waiting_account', account_id: null, error: `No Razorpay linked account for this ${p.type} yet` })
      report.results.push({ party: p.type, status: 'waiting_account', amount: rupees(p.amount) })
      continue
    }
    if (p.amount < 100) { // Razorpay minimum transfer is ₹1
      await finish(row, { status: 'failed', account_id: acc, error: 'Amount below ₹1, nothing to send' })
      report.results.push({ party: p.type, status: 'failed', error: 'below ₹1' })
      continue
    }
    if (needed > available) {
      const msg = `Payment after Razorpay fee is ₹${rupees(available)} but shares need ₹${rupees(needed)}. Check the promo discount or rider pay, then settle by hand.`
      await finish(row, { status: 'failed', account_id: acc, error: msg })
      report.results.push({ party: p.type, status: 'failed', error: msg })
      continue
    }
    try {
      const out = await razorpay(`payments/${order.razorpay_payment_id}/transfers`, {
        transfers: [{
          account: acc, amount: p.amount, currency: 'INR',
          notes: { order: order.code, party: p.type }, linked_account_notes: ['order'],
          on_hold: false,
        }],
      })
      const trf = out?.items?.[0]
      if (!trf || trf.status === 'failed') throw new Error(trf?.error?.description || 'Transfer failed')
      await finish(row, { status: 'sent', account_id: acc, razorpay_transfer_id: trf.id, error: null })
      report.results.push({ party: p.type, status: 'sent', amount: rupees(p.amount), transfer: trf.id })
    } catch (e) {
      await finish(row, { status: 'failed', account_id: acc, error: String(e.message || e).slice(0, 500) })
      report.results.push({ party: p.type, status: 'failed', error: String(e.message || e) })
    }
  }
  return report
}

// Delivered online-paid orders from the last `days` days that still need payouts.
export async function settleRecent(days = 30, limit = 50) {
  const since = new Date(Date.now() - days * 864e5).toISOString()
  const orders = await db(`orders?status=eq.delivered&payment_method=eq.razorpay&payment_status=eq.paid&created_at=gte.${enc(since)}&select=id&order=created_at.asc&limit=500`)
  if (!orders.length) return []
  const done = await db(`payouts?status=eq.sent&order_id=in.(${orders.map((o) => o.id).join(',')})&select=order_id,party_type`)
  const [settings] = await db('settings?id=eq.1&select=route_enabled')
  if (!settings?.route_enabled) return [{ skipped: 'Route payouts are switched off in Settings' }]
  const out = []
  for (const o of orders) {
    if (out.length >= limit) break
    // Fully paid out already (shop and rider both sent): skip without calling Razorpay.
    const sent = done.filter((d) => d.order_id === o.id).map((d) => d.party_type)
    if (sent.includes('shop') && sent.includes('rider')) continue
    const r = await settleOrder(o.id)
    if (r.results?.length) out.push(r)
  }
  return out
}
