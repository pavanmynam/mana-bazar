// Payouts: when an online-paid order is delivered, send the shop owner's share
// and the rider's pay from that payment to them. Mee Bazar keeps the rest.
//   Razorpay orders -> Razorpay Route transfers to Linked Accounts (acc_...)
//   Cashfree orders -> Cashfree Easy Split to Vendors (vendor ids)
//
//   shop  gets  item total − commission %        (same as the owner's Earnings screen)
//   rider gets  "rider pay per order" from Settings
//   Mee Bazar keeps delivery fee + commission − promo discount − rider pay − Razorpay fee
//
// Safe to call many times for the same order: each (order, shop|rider) pair has
// one row in `payouts`, and only the caller that creates or re-claims that row
// may send money for it. Nothing is sent while settings.route_enabled is off.
import { cashfree, cfOrderId, db, razorpay } from './server.js'

const enc = encodeURIComponent
const paise = (rupees) => Math.round(Number(rupees) * 100)
const rupees = (p) => Math.round(p) / 100
const now = () => new Date().toISOString()

// What each side should get for one order, in paise.
// commissionRs: what the shop wallet wrote down for this order (the shop's own %); without it, the common %.
export function splitOrder(order, settings, commissionRs = null) {
  const items = paise(order.item_total)
  const commission = commissionRs != null ? paise(commissionRs) : Math.round((items * Number(settings.commission_percent || 0)) / 100)
  const shop = items - commission
  // Rider pay is worked out per order by distance (orders.rider_pay); older orders fall back to the flat setting.
  const rider = order.delivery_partner_id ? paise(order.rider_pay ?? settings.partner_pay_per_order ?? 0) : 0
  return { shop, rider, total: paise(order.total), commission }
}

// The order's commission: its wallet line once delivered, before that the shop's own % (null = common %).
export async function orderCommission(order) {
  const [line] = await db(`wallet_entries?order_id=eq.${order.id}&select=commission`)
  if (line) return Number(line.commission)
  const [w] = await db(`shop_wallets?shop_id=eq.${order.shop_id}&select=commission_percent`)
  return w?.commission_percent == null ? null : Math.round(Number(order.item_total) * Number(w.commission_percent)) / 100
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

  // select=* so this keeps working before the payment_gateway column exists.
  const [order] = await db(`orders?id=eq.${enc(orderId)}&select=*`)
  if (!order) return { order_id: orderId, skipped: 'Order not found' }
  if (order.status !== 'delivered') return { order: order.code, skipped: 'Order is not delivered yet' }
  if (order.payment_method !== 'razorpay' || order.payment_status !== 'paid') return { order: order.code, skipped: 'Not an online-paid order (cash orders are settled by hand)' }
  if (!order.razorpay_payment_id) return { order: order.code, skipped: 'No Razorpay payment id on this order' }

  const split = splitOrder(order, settings, await orderCommission(order))
  const parties = [{ type: 'shop', id: order.shop_id, amount: split.shop }]
  if (order.delivery_partner_id && split.rider > 0) parties.push({ type: 'rider', id: order.delivery_partner_id, amount: split.rider })

  const sentBefore = await db(`payouts?order_id=eq.${order.id}&status=eq.sent&select=party_type,amount`)
  const alreadySent = sentBefore.reduce((s, r) => s + paise(r.amount), 0)
  const todo = parties.filter((p) => !sentBefore.some((r) => r.party_type === p.type))
  if (!todo.length) return { order: order.code, skipped: 'Already paid out' }
  if (order.payment_gateway === 'cashfree') return settleCashfree(order, todo)

  // Route only lets us pass on what is left after Razorpay's fee and tax.
  const payment = await razorpay(`payments/${order.razorpay_payment_id}`)
  if (payment.status !== 'captured') return { order: order.code, skipped: `Payment is ${payment.status}, not captured` }
  const available = Number(payment.amount) - Number(payment.fee || 0) - Number(payment.tax || 0) - alreadySent
  const needed = todo.reduce((s, p) => s + p.amount, 0)

  const accounts = await db(`payout_accounts?select=*&or=(${parties.map((p) => `and(party_type.eq.${p.type},party_id.eq.${p.id})`).join(',')})`)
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

// Cashfree Easy Split: one split call per order covering the shop and the rider
// together (Cashfree takes one split per order), so it waits until both have a
// vendor id. Cashfree must receive the split within its split window after
// payment (2 days by default); after that the money stays with Mee Bazar.
async function settleCashfree(order, todo) {
  const report = { order: order.code, gateway: 'cashfree', results: [] }
  const accounts = await db(`payout_accounts?select=*&or=(${todo.map((p) => `and(party_type.eq.${p.type},party_id.eq.${p.id})`).join(',')})`)
  const vendorOf = (p) => accounts.find((a) => a.party_type === p.type && a.party_id === p.id)?.cashfree_vendor_id || null
  const needed = todo.reduce((s, p) => s + p.amount, 0)

  // Claim every row first so no other request splits this order at the same time.
  const rows = []
  for (const p of todo) {
    const row = await claim(order.id, p.type, p.id, p.amount)
    if (!row) {
      for (const r of rows) await finish(r, { status: 'failed', error: 'Another payout for this order was running; will retry' })
      return { ...report, results: [{ status: 'already in progress or sent' }] }
    }
    rows.push(row)
  }
  const missing = todo.filter((p) => !vendorOf(p))
  if (missing.length) {
    for (const [i, p] of todo.entries()) {
      await finish(rows[i], { status: 'waiting_account', account_id: vendorOf(p), error: `No Cashfree vendor id for the ${missing.map((m) => m.type).join(' and ')} yet` })
    }
    return { ...report, results: todo.map((p) => ({ party: p.type, status: 'waiting_account', amount: rupees(p.amount) })) }
  }
  const fail = async (msg) => {
    for (const [i, p] of todo.entries()) await finish(rows[i], { status: 'failed', account_id: vendorOf(p), error: msg })
    return { ...report, results: todo.map((p) => ({ party: p.type, status: 'failed', error: msg })) }
  }
  if (needed > paise(order.total)) return fail(`Order total is ₹${rupees(paise(order.total))} but shares need ₹${rupees(needed)}. Check the promo discount or rider pay, then settle by hand.`)
  if (todo.some((p) => p.amount < 100)) return fail('A share is below ₹1, nothing to send')
  try {
    const out = await cashfree(`easy-split/orders/${cfOrderId(order.id)}/split`, {
      method: 'POST',
      body: { split: todo.map((p) => ({ vendor_id: vendorOf(p), amount: rupees(p.amount), tags: { order: String(order.code), party: p.type } })) },
    })
    if (out?.status && out.status !== 'OK') throw new Error(out.message || 'Split failed')
    for (const [i, p] of todo.entries()) {
      await finish(rows[i], { status: 'sent', account_id: vendorOf(p), razorpay_transfer_id: `cashfree_split:${cfOrderId(order.id)}`, error: null })
    }
    return { ...report, results: todo.map((p) => ({ party: p.type, status: 'sent', amount: rupees(p.amount) })) }
  } catch (e) {
    const msg = String(e.message || e)
    return fail(/eligible|window|expired|already processed/i.test(msg) ? `Cashfree could not split this order (${msg}). The split window after payment may have passed; pay this one by hand.` : msg.slice(0, 500))
  }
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
