// Push notifications (Web Push) for riders and shop owners: a new order
// reaches them even when Mee Bazar is minimized or the phone is locked.
// Runs inside /api/agent (?task=push-key | push-subscribe | push-order | push-shop),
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

export async function pushTask(task, request) {
  try {
    if (task === 'push-key') return json({ publicKey: (await vapid()).publicKey })

    const user = await currentUser(request)
    if (!user) return json({ error: 'Please log in again' }, 401)
    const body = await request.json().catch(() => ({}))

    if (task === 'push-subscribe') {
      const [p] = await db(`profiles?id=eq.${user.id}&select=role`)
      if (!['delivery', 'owner'].includes(p?.role)) return json({ error: 'Only riders and shop owners get order alerts' }, 403)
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
      const claimed = await db(`orders?id=eq.${id}&customer_id=eq.${user.id}&status=eq.placed&shop_push_at=is.null&select=id,code,shop_id,items,total,payment_method`,
        { method: 'PATCH', body: { shop_push_at: new Date().toISOString() } })
      const o = claimed?.[0]
      if (!o) return json({ ok: true, sent: 0 })
      const [shop] = await db(`shops?id=eq.${o.shop_id}&select=owner_id`)
      if (!shop?.owner_id) return json({ ok: true, sent: 0 })
      const subs = await db(`push_subscriptions?user_id=eq.${shop.owner_id}&select=endpoint,p256dh,auth`)
      const items = (o.items || []).reduce((n, i) => n + (i.qty || 0), 0)
      const sent = await sendAll(subs, {
        title: `🛒 New order #${o.code}`,
        body: `${items} items · ₹${o.total} · Tap to accept`,
        url: '/partner', tag: `shop-order-${o.id}`,
      })
      return json({ ok: true, sent })
    }

    if (task === 'push-order') {
      const id = String(body.orderId || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad order' }, 400)
      // Claim the order for alerting once: only if it is waiting for a rider and not alerted yet.
      const claimed = await db(`orders?id=eq.${id}&delivery_partner_id=is.null&rider_push_at=is.null&status=in.(accepted,packed)&select=id,code,shop_id,items,total,payment_method`,
        { method: 'PATCH', body: { rider_push_at: new Date().toISOString() } })
      const o = claimed?.[0]
      if (!o) return json({ ok: true, sent: 0 })
      const [shop] = await db(`shops?id=eq.${o.shop_id}&select=name,lat,lng`)
      const riders = await db('delivery_partners?approved=eq.true&is_online=eq.true&select=id,current_lat,current_lng')
      const ids = riders.filter((r) => { const d = km(shop?.lat, shop?.lng, r.current_lat, r.current_lng); return d == null || d <= NEAR_KM }).map((r) => r.id)
      if (!ids.length) return json({ ok: true, sent: 0 })
      const subs = await db(`push_subscriptions?user_id=in.(${ids.join(',')})&select=endpoint,p256dh,auth`)
      const items = (o.items || []).reduce((n, i) => n + (i.qty || 0), 0)
      const sent = await sendAll(subs, {
        title: '🛵 New delivery order',
        body: `${shop?.name || 'Shop'} · ${items} items${String(o.payment_method).toLowerCase() === 'cod' ? ` · Collect ₹${o.total}` : ' · Prepaid'}`,
        url: '/delivery', tag: `order-${o.id}`,
      })
      return json({ ok: true, sent })
    }
    return json({ error: 'unknown task' }, 400)
  } catch (e) {
    console.error('[push]', e)
    return json({ error: 'Push alerts are not ready yet' }, 503)
  }
}
