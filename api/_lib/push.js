// Push notifications (Web Push) for riders, shop owners and customers: alerts
// reach them even when Mee Bazar is minimized or the phone is locked.
//   push-shop   : new order -> shop owner
//   push-order  : order accepted/packed (or a rider left it) -> nearby online riders
//   push-status : any later step -> customer (accepted, rider coming, on the way,
//                 delivered, rejected, cancelled), and cancellations -> shop / rider
// Runs inside /api/agent (?task=push-key | push-subscribe | push-order | push-shop | push-status),
// because the Vercel free plan allows only 12 functions.
//
// The VAPID key pair (the server's "signature" for push messages) is made
// automatically the first time and kept in the server-only table push_config,
// so nothing needs to be set up in Vercel.
import webpush from 'web-push'
import { currentUser, db, json } from './server.js'

const NEAR_KM = 15 // only riders within this distance of the shop (when their location is known)

let keys = null
async function vapid() {
  if (keys) return keys
  let [row] = await db('push_config?id=eq.1&select=public_key,private_key')
  if (!row) {
    const k = webpush.generateVAPIDKeys()
    await db('push_config', { method: 'POST', body: { id: 1, public_key: k.publicKey, private_key: k.privateKey }, prefer: 'resolution=ignore-duplicates,return=minimal' })
    ;[row] = await db('push_config?id=eq.1&select=public_key,private_key') // another request may have won the race
  }
  keys = { publicKey: row.public_key, privateKey: row.private_key }
  webpush.setVapidDetails('mailto:manabazarhyderabad@gmail.com', keys.publicKey, keys.privateKey)
  return keys
}

const km = (a, b, c, d) => {
  if ([a, b, c, d].some((v) => v == null)) return null
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2
  return 12742 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))
}

async function sendAll(subs, message) {
  if (!subs?.length) return 0
  await vapid()
  const payload = JSON.stringify(message)
  let sent = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: 'high' })
      sent++
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { // phone unsubscribed or app removed
        await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {})
      } else console.error('[push]', e.statusCode, e.body)
    }
  }))
  return sent
}

// Order waiting for a rider: alert nearby online riders once (claimed with rider_push_at).
async function alertRiders(id) {
  const claimed = await db(`orders?id=eq.${id}&delivery_partner_id=is.null&self_delivery=eq.false&rider_push_at=is.null&status=in.(accepted,packed)&select=id,code,shop_id,items,total,payment_method`,
    { method: 'PATCH', body: { rider_push_at: new Date().toISOString() } })
  const o = claimed?.[0]
  if (!o) return 0
  const [shop] = await db(`shops?id=eq.${o.shop_id}&select=name,lat,lng,self_delivery_until`)
  if (shop?.self_delivery_until && Date.parse(shop.self_delivery_until) > Date.now()) return 0 // shop delivers itself today
  const riders = await db('delivery_partners?approved=eq.true&is_online=eq.true&select=id,current_lat,current_lng')
  const ids = riders.filter((r) => { const d = km(shop?.lat, shop?.lng, r.current_lat, r.current_lng); return d == null || d <= NEAR_KM }).map((r) => r.id)
  if (!ids.length) return 0
  const subs = await db(`push_subscriptions?user_id=in.(${ids.join(',')})&select=endpoint,p256dh,auth`)
  const items = (o.items || []).reduce((n, i) => n + (i.qty || 0), 0)
  return sendAll(subs, {
    title: '🛵 New delivery order',
    body: `${shop?.name || 'Shop'} · ${items} items${String(o.payment_method).toLowerCase() === 'cod' ? ` · Collect ₹${o.total}` : ' · Prepaid'}`,
    url: '/delivery', tag: `order-${o.id}`,
  })
}

export async function pushTask(task, request) {
  try {
    if (task === 'push-key') return json({ publicKey: (await vapid()).publicKey })

    const user = await currentUser(request)
    if (!user) return json({ error: 'Please log in again' }, 401)
    const body = await request.json().catch(() => ({}))

    if (task === 'push-subscribe') {
      // Everyone with a login gets alerts: riders and shops for new orders, customers for order updates.
      // (One mobile number can be customer, rider and shop owner, so the role is not checked here.)
      const s = body.subscription || {}
      if (!/^https:\/\//.test(s.endpoint || '') || !s.keys?.p256dh || !s.keys?.auth) return json({ error: 'bad subscription' }, 400)
      await db('push_subscriptions', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { endpoint: s.endpoint, user_id: user.id, p256dh: s.keys.p256dh, auth: s.keys.auth },
      })
      return json({ ok: true })
    }

    if (task === 'push-shop') {
      // A customer placed an order: alert the shop owner once.
      const id = String(body.orderId || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad order' }, 400)
      const claimed = await db(`orders?id=eq.${id}&customer_id=eq.${user.id}&status=eq.placed&shop_push_at=is.null&select=id,code,shop_id,items,total,payment_method,address`,
        { method: 'PATCH', body: { shop_push_at: new Date().toISOString() } })
      const o = claimed?.[0]
      if (!o) return json({ ok: true, sent: 0 })
      const [shop] = await db(`shops?id=eq.${o.shop_id}&select=owner_id,self_delivery_until`)
      if (!shop?.owner_id) return json({ ok: true, sent: 0 })
      const subs = await db(`push_subscriptions?user_id=eq.${shop.owner_id}&select=endpoint,p256dh,auth`)
      const items = (o.items || []).reduce((n, i) => n + (i.qty || 0), 0)
      // "Today I deliver myself" is on: tell the owner where the customer is right away.
      const selfToday = shop.self_delivery_until && Date.parse(shop.self_delivery_until) > Date.now()
      const sent = await sendAll(subs, {
        title: `🛒 New order #${o.code}`,
        body: `${items} items · ₹${o.total} · Tap to accept${selfToday && o.address ? `\n📍 Deliver to: ${String(o.address).slice(0, 90)}` : ''}`,
        url: '/partner', tag: `shop-order-${o.id}`,
      })
      return json({ ok: true, sent })
    }

    if (task === 'push-status') {
      // Someone moved an order on (shop, rider or customer). The server reads the
      // order itself and alerts the other people once per step.
      const id = String(body.orderId || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad order' }, 400)
      const [o] = await db(`orders?id=eq.${id}&select=id,code,status,customer_id,shop_id,delivery_partner_id,self_delivery,reject_reason,total,payment_method,address,status_push_key,rider_push_at`)
      if (!o) return json({ ok: true, sent: 0 })
      const [shop] = await db(`shops?id=eq.${o.shop_id}&select=name,owner_id,phone,self_delivery_until`)
      const parties = [o.customer_id, o.delivery_partner_id, shop?.owner_id]
      if (!parties.includes(user.id)) {
        const [me] = await db(`profiles?id=eq.${user.id}&select=role`)
        if (me?.role !== 'admin') return json({ error: 'Not your order' }, 403)
      }
      // A rider gave the order back before pickup: alert the other riders again.
      if (!o.delivery_partner_id && ['accepted', 'packed'].includes(o.status) && !o.rider_push_at && !o.self_delivery) {
        await alertRiders(o.id)
      }
      // :r = a rider has the order, :s = the shop delivers it itself
      const shopDelivers = !o.delivery_partner_id && (o.self_delivery || (shop?.self_delivery_until && Date.parse(shop.self_delivery_until) > Date.now()))
      const active = ['accepted', 'packed', 'picked_up', 'out_for_delivery'].includes(o.status)
      const key = o.status + (o.delivery_partner_id && ['accepted', 'packed'].includes(o.status) ? ':r' : shopDelivers && active ? ':s' : '')
      if (key === o.status_push_key || o.status === 'placed') return json({ ok: true, sent: 0 })
      // Claim this step so two calls don't both alert.
      const was = o.status_push_key == null ? 'is.null' : `eq.${encodeURIComponent(o.status_push_key)}`
      const claimed = await db(`orders?id=eq.${id}&status_push_key=${was}&select=id`, { method: 'PATCH', body: { status_push_key: key } })
      if (!claimed?.length) return json({ ok: true, sent: 0 })

      const shopName = shop?.name || 'The shop'
      const why = o.reject_reason ? ` · ${String(o.reject_reason).slice(0, 80)}` : ''
      let rider = null
      if (o.delivery_partner_id) [rider] = await db(`profiles?id=eq.${o.delivery_partner_id}&select=name`)
      const toCustomer = {
        accepted: { title: `✅ ${shopName} accepted your order`, body: `Order #${o.code} is being packed` },
        packed: { title: '📦 Your order is packed', body: o.self_delivery ? `${shopName} will deliver it to you` : `Order #${o.code} · finding a rider` },
        'accepted:r': { title: `🛵 ${rider?.name || 'Your rider'} is going to the shop`, body: `Order #${o.code} · track live in Mee Bazar` },
        'packed:r': { title: `🛵 ${rider?.name || 'Your rider'} is going to the shop`, body: `Order #${o.code} · track live in Mee Bazar` },
        'accepted:s': { title: `🏪 ${shopName} accepted · they will deliver it themselves`, body: `Order #${o.code}${shop?.phone ? ` · Shop 📞 ${shop.phone}` : ''}` },
        'packed:s': { title: `🏪 ${shopName} will deliver your order themselves`, body: `Order #${o.code} is packed${shop?.phone ? ` · Shop 📞 ${shop.phone}` : ''}` },
        'picked_up:s': { title: `🏪 ${shopName} is on the way with your order`, body: 'Keep your 4-digit delivery PIN ready' },
        'out_for_delivery:s': { title: `🏪 ${shopName} is on the way with your order`, body: 'Keep your 4-digit delivery PIN ready' },
        picked_up: { title: '🛵 Your order is on the way!', body: 'Keep your 4-digit delivery PIN ready' },
        out_for_delivery: { title: '🛵 Your order is on the way!', body: 'Keep your 4-digit delivery PIN ready' },
        delivered: { title: '🎉 Order delivered', body: `Thank you! Rate ${shopName} in Mee Bazar` },
        rejected: { title: `❌ ${shopName} could not take your order`, body: `Order #${o.code}${why}` },
        cancelled: { title: '❌ Your order was cancelled', body: `Order #${o.code}${why}` },
      }[key]

      const subsOf = async (uid) => (uid ? db(`push_subscriptions?user_id=eq.${uid}&select=endpoint,p256dh,auth`) : [])
      let sent = 0
      // The customer hears about every step (except a cancel they did themselves).
      if (toCustomer && user.id !== o.customer_id) {
        sent += await sendAll(await subsOf(o.customer_id), { ...toCustomer, url: '/app', tag: `my-order-${o.id}` })
      }
      if (o.status === 'cancelled') {
        const msg = { title: `❌ Order #${o.code} cancelled`, body: `${o.reject_reason || 'Cancelled by the customer'}`.slice(0, 120) }
        if (shop?.owner_id && user.id !== shop.owner_id) sent += await sendAll(await subsOf(shop.owner_id), { ...msg, url: '/partner', tag: `shop-order-${o.id}` })
        if (o.delivery_partner_id && user.id !== o.delivery_partner_id) sent += await sendAll(await subsOf(o.delivery_partner_id), { ...msg, url: '/delivery', tag: `order-${o.id}` })
      }
      return json({ ok: true, sent })
    }

    if (task === 'push-items') {
      // At the door the customer paid the items money to the shop's UPI: ask the shop to check (once).
      const id = String(body.orderId || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad order' }, 400)
      const claimed = await db(`orders?id=eq.${id}&items_pay=eq.upi_claimed&items_push_at=is.null&select=id,code,shop_id,total,delivery_fee,fee_status,customer_id,delivery_partner_id`,
        { method: 'PATCH', body: { items_push_at: new Date().toISOString() } })
      const o = claimed?.[0]
      if (!o) return json({ ok: true, sent: 0 })
      const [shop] = await db(`shops?id=eq.${o.shop_id}&select=owner_id`)
      if (![o.customer_id, o.delivery_partner_id, shop?.owner_id].includes(user.id)) return json({ ok: true, sent: 0 })
      const items = Number(o.total) - (['none', 'to_shop'].includes(o.fee_status) ? 0 : Number(o.delivery_fee || 0))
      const subs = shop?.owner_id ? await db(`push_subscriptions?user_id=eq.${shop.owner_id}&select=endpoint,p256dh,auth`) : []
      const sent = await sendAll(subs, {
        title: `💰 ₹${items} మీ UPI కి వచ్చిందా?`,
        body: `Order #${o.code} · customer paid by UPI. Tap and press ✅ Received`,
        url: '/partner', tag: `shop-pay-${o.id}`,
      })
      return json({ ok: true, sent })
    }

    if (task === 'push-order') {
      const id = String(body.orderId || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad order' }, 400)
      return json({ ok: true, sent: await alertRiders(id) })
    }
    return json({ error: 'unknown task' }, 400)
  } catch (e) {
    console.error('[push]', e)
    return json({ error: 'Push alerts are not ready yet' }, 503)
  }
}
