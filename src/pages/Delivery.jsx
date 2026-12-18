import { shopQr, isUpiId } from '../upi'
import { useEffect, useRef, useState } from 'react'
import {
  useStore, reloadData, setRiderOnline, sendRiderLocation, acceptDelivery, setOrderStatus, deliverWithPin, riderDropOrder,
  money, timeAgo, distanceKm, STATUS_LABEL, upiPayLink, upiQrImage, enableRiderPush, riderPushState,
  setItemsPayment, riderPayState, riderReadyAt, saveRiderUpi,
} from '../store'
import { BottomNav, StatusBadge, Stat } from './ui'
import { PushAsk, SoundAsk } from './alerts'
import { ChangePassword, DeleteMyAccount, FxSettings, HelpChat } from './Customer'
import { LegalLinks } from './Legal'
import { RiderKyc } from './ShopProfile'
import { sfx, startRing, stopRing, unlockAudio } from '../fx'

// Rider app (Mee Bazar Delivery): go online → see packed orders nearby →
// accept → pick up at shop → deliver (customer's 4-digit PIN) → for COD,
// collect items cash for the shop and the delivery fee for Mee Bazar.
// While online the phone's GPS is sent every ~15 s so customers see the
// rider moving on their tracking map.
const DONE = ['delivered', 'cancelled', 'rejected']
const navUrl = (lat, lng, address) => lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=two-wheeler`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || '')}`
const km = (d) => (d == null ? '' : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`)

// Batching (same-way orders): a rider can carry up to MAX_ORDERS at once.
// After the first order, only orders "on the way" are offered: the new shop
// is close to the rider or to a shop they still have to visit, the new
// customer is close to one of their current drops, and the order is from
// today so every pickup and delivery finishes the same day.
// (The database also enforces the 5-order and same-day rules.)
const MAX_ORDERS = 5
const SHOP_NEAR_KM = 2 // new pickup within 2 km of the rider / a pending pickup
const DROP_NEAR_KM = 3 // new drop within 3 km of a current drop
const isToday = (t) => t && new Date(t).toDateString() === new Date().toDateString()
function onTheWay(o, active, db, pos) {
  if (!isToday(o.createdAt)) return null
  const s = db.shops.find((x) => x.id === o.shopId)
  if (!s) return null
  const pickups = active.filter((a) => ['accepted', 'packed'].includes(a.status))
    .map((a) => db.shops.find((x) => x.id === a.shopId)).filter(Boolean)
  const shopDists = [pos && distanceKm(pos.lat, pos.lng, s.lat, s.lng), ...pickups.map((p) => distanceKm(p.lat, p.lng, s.lat, s.lng))]
    .filter((d) => d != null)
  const dropDists = active.map((a) => distanceKm(a.lat, a.lng, o.lat, o.lng)).filter((d) => d != null)
  if (!shopDists.length || !dropDists.length) return null
  const shopGap = Math.min(...shopDists)
  const dropGap = Math.min(...dropDists)
  return shopGap <= SHOP_NEAR_KM && dropGap <= DROP_NEAR_KM ? { shopGap, dropGap } : null
}

function useRiderGps(active) {
  const [pos, setPos] = useState(null)
  const [err, setErr] = useState('')
  const lastSent = useRef(0)
  useEffect(() => {
    if (!active) return
    if (!navigator.geolocation) { setErr('GPS not available on this phone'); return }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lng: p.coords.longitude }
        setPos(here); setErr('')
        if (Date.now() - lastSent.current > 5000) { lastSent.current = Date.now(); sendRiderLocation(here.lat, here.lng) } // every 5 s: customers see the bike move live
      },
      (e) => setErr(e.code === 1 ? 'Location permission is blocked. Allow location for this site so customers can track you.' : 'Waiting for GPS signal…'),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [active])
  // Phones stop GPS when the screen turns off, and the customer's map would
  // freeze. While online, keep the screen awake (like Google Maps navigation).
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let lock = null, dead = false
    const grab = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((l) => { if (dead) l.release(); else lock = l }).catch(() => {}) }
    grab()
    document.addEventListener('visibilitychange', grab)
    return () => { dead = true; document.removeEventListener('visibilitychange', grab); lock?.release().catch(() => {}) }
  }, [active])
  return { pos, err }
}

export default function Delivery({ user }) {
  const { db } = useStore()
  const [tab, setTab] = useState('home')
  const me = db.partners.find((p) => p.id === user.id)
  const online = !!me?.online && !!me?.approved
  const { pos, err } = useRiderGps(online)

  const mine = db.orders.filter((o) => o.partnerId === user.id)
  const active = mine.filter((o) => !DONE.includes(o.status))
  const waiting = db.orders.filter((o) => !o.partnerId && ['accepted', 'packed'].includes(o.status))
  const full = active.length >= MAX_ORDERS
  // No order yet → every waiting order. Already carrying some → only same-way
  // orders from today, until 5.
  const way = new Map()
  if (!full && active.length > 0) waiting.forEach((o) => { const w = onTheWay(o, active, db, pos); if (w) way.set(o.id, w) })
  const available = full ? [] : active.length === 0 ? waiting : waiting.filter((o) => way.has(o.id))
  // Riders are not on the realtime feed (their GPS pings would reload every
  // screen), so the rider app refreshes the order list itself while online.
  useEffect(() => {
    if (!online) return
    const t = setInterval(() => reloadData(), 12000)
    return () => clearInterval(t)
  }, [online])
  // Rapido-style alert: every order a rider has not seen yet pops up full
  // screen with a ring, one at a time. Orders already waiting when the rider
  // goes online pop up too. "Skip" only hides it from the popup (still listed).
  const seen = useRef(new Set())
  const [popupId, setPopupId] = useState(null)
  const freeRider = online && !full
  useEffect(() => {
    if (!freeRider) { setPopupId(null); return }
    if (popupId && available.some((o) => o.id === popupId)) return
    const next = available.find((o) => !seen.current.has(o.id))
    setPopupId(next ? next.id : null)
    if (next) {
      seen.current.add(next.id)
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const s = db.shops.find((x) => x.id === next.shopId)
        navigator.serviceWorker?.ready.then((r) => r.showNotification('🛵 New delivery order', {
          body: `${s?.name || 'Shop'} · ${next.items.reduce((n, i) => n + i.qty, 0)} items`, tag: 'mb-new-order', renotify: true, requireInteraction: true,
        })).catch(() => {})
      }
    }
  }, [freeRider, available, popupId, db.shops])
  const popupOrder = popupId ? available.find((o) => o.id === popupId) : null
  const [push, setPush] = useState(riderPushState())
  // Already allowed: make sure this phone is registered (new phone, cleared data…).
  useEffect(() => { if (online && riderPushState() === 'granted') enableRiderPush().then(setPush) }, [online])
  useEffect(() => {
    if (popupOrder) startRing(); else stopRing()
    return () => stopRing()
  }, [popupOrder])

  let body
  if (!me) {
    body = <div className="card center"><div className="logo-big">🛵</div><h2>Rider profile missing</h2><p>Please contact Mee Bazar support to finish your rider registration.</p></div>
  } else if (!me.approved) {
    body = (
      <div className="card center">
        <div className="logo-big">⏳</div>
        <h2>Waiting for approval</h2>
        <p>Thanks for joining Mee Bazar Delivery! Our team will verify your details and call you on <b>{user.phone}</b>.</p>
        <p className="muted">Vehicle: {me.vehicleType} · {me.vehicleNumber}</p>
        <button className="btn" onClick={() => reloadData()}>🔄 Check approval status</button>
      </div>
    )
    body = <>{body}<RiderKyc me={me} /></>
  } else if (tab === 'home') {
    body = (
      <>
        <div className={'card rider-status ' + (online ? 'on' : 'off')}>
          <div>
            <b>{online ? '🟢 You are online' : '⚪ You are offline'}</b>
            <small>{online ? (err || (pos ? 'Sharing live location with customers · keep Mee Bazar open while delivering' : 'Getting GPS…')) : 'Go online to receive delivery orders'}</small>
          </div>
          <button className={'btn ' + (online ? 'ghost' : 'primary')} onClick={() => {
            if (!online) {
              unlockAudio() // this tap lets the order ring play later
              enableRiderPush().then(setPush) // order alerts even when the app is minimized
            }
            if (!online && navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(
                (p) => setRiderOnline(true, { lat: p.coords.latitude, lng: p.coords.longitude }),
                () => setRiderOnline(true), { enableHighAccuracy: true, timeout: 10000 })
            } else setRiderOnline(!online)
          }}>{online ? 'Go offline' : 'Go online'}</button>
        </div>

        {online && push !== 'on' && <PushAsk push={push} setPush={setPush} />}
        {online && <SoundAsk />}
        {active.map((o) => <ActiveDelivery key={o.id} o={o} db={db} pos={pos} />)}

        {online && full && (
          <div className="empty">🛵 You have {MAX_ORDERS} orders — the maximum. Deliver them to get new orders.</div>
        )}
        {online && !full && (
          <>
            {active.length === 0
              ? <h3 className="section-title">📦 Orders waiting for a rider <small>· {available.length}</small></h3>
              : <h3 className="section-title">🧭 Same-way orders · add to your trip <small>· {active.length}/{MAX_ORDERS} taken</small></h3>}
            {available.length === 0 && (active.length === 0
              ? <div className="empty">No orders right now. Keep the app open — new orders appear here with a sound.</div>
              : <div className="empty">No other orders on your way right now. Orders near your pickups and drops will appear here with a sound.</div>)}
            {available
              .map((o) => {
                const s = db.shops.find((x) => x.id === o.shopId)
                return { o, s, toShop: pos && s ? distanceKm(pos.lat, pos.lng, s.lat, s.lng) : null, trip: s ? distanceKm(s.lat, s.lng, o.lat, o.lng) : null }
              })
              .sort((a, b) => (a.toShop ?? 99) - (b.toShop ?? 99))
              .map(({ o, s, toShop, trip }) => (
                <div key={o.id} className="card rider-job">
                  <div className="row"><b>{s?.icon} {s?.name}</b><StatusBadge s={o.status} /></div>
                  <small className="muted">{s?.address}</small>
                  {o.riderPay != null && <div className="rider-earn">💰 మీకు <b>{money(o.riderPay)}</b>{o.riderKm ? ` · ${km(o.riderKm)}` : ''}</div>}
                  <div className="job-meta">
                    {toShop != null && <span>🛵→🏪 {km(toShop)}</span>}
                    {trip != null && <span>🏪→🏠 {km(trip)}</span>}
                    <span>{o.items.reduce((n, i) => n + i.qty, 0)} items</span>
                    <span>{o.payment === 'COD' ? `💵 Collect ${money(o.total)}` : '✅ Prepaid'}</span>
                    {way.has(o.id) && <span>🧭 On your way · drop {km(way.get(o.id).dropGap)} from your drops</span>}
                  </div>
                  <button className="btn primary block" onClick={async () => {
                    const e = await acceptDelivery(o.id)
                    if (e) alert(e); else sfx.add()
                  }}>Accept delivery</button>
                </div>
              ))}
          </>
        )}
      </>
    )
  } else if (tab === 'history') {
    const today = new Date().toDateString()
    const done = mine.filter((o) => o.status === 'delivered')
    const todays = done.filter((o) => new Date(o.deliveredAt || o.createdAt).toDateString() === today)
    // COD cash in hand today. If the customer paid the fee by UPI to Mee Bazar, the rider only took the items money.
    const cash = todays.filter((o) => o.payment === 'COD').reduce((t, o) => t + o.total - (o.feeStatus === 'upi_claimed' ? o.deliveryFee : 0), 0)
    const feeCash = done.filter((o) => o.feeStatus === 'cash_with_rider').reduce((t, o) => t + o.deliveryFee, 0)
    // Rider pay: held for a few days after delivery, then Mee Bazar pays it to the rider's UPI.
    const hold = db.settings.riderHoldDays ?? 3
    const sumBy = (st) => done.filter((o) => riderPayState(o, hold) === st).reduce((t, o) => t + (o.riderPay || 0), 0)
    body = (
      <>
        <h2 className="page-title">My deliveries</h2>
        <div className="stats">
          <Stat icon="📦" label="Delivered today" value={todays.length} />
          <Stat icon="💰" label="My earnings today" value={money(todays.reduce((t, o) => t + (o.riderPay || 0), 0))} tone="green" />
          <Stat icon="📅" label="Earnings this month" value={money(done.filter((o) => { const d = new Date(o.deliveredAt || o.createdAt), n = new Date(); return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear() }).reduce((t, o) => t + (o.riderPay || 0), 0))} />
          <Stat icon="🔒" label={`On hold (${hold} days)`} value={money(sumBy('hold'))} />
          <Stat icon="✅" label="Ready — Mee Bazar will pay" value={money(sumBy('ready'))} tone="green" />
          <Stat icon="💸" label="Paid to you" value={money(sumBy('paid'))} />
          <Stat icon="💵" label="Cash collected today" value={money(cash)} />
          <Stat icon="🏆" label="All-time deliveries" value={done.length} />
        </div>
        {!me?.upiId && done.length > 0 && <div className="warn">💸 Add your UPI ID in Profile so Mee Bazar can pay your earnings.</div>}
        {cash > 0 && <div className="warn">💵 {money(cash)} cash collected today — give each shop its items money.</div>}
        {feeCash > 0 && <div className="warn">🏦 You are holding {money(feeCash)} delivery fees in cash — pay this to Mee Bazar (UPI {db.settings.companyUpiId || 'as told by Mee Bazar'}).</div>}
        {mine.length === 0 && <div className="empty">No deliveries yet</div>}
        {mine.map((o) => {
          const s = db.shops.find((x) => x.id === o.shopId)
          return (
            <div key={o.id} className="card">
              <div className="row"><b>#{o.code} · {s?.name}</b><StatusBadge s={o.status} /></div>
              <small className="muted">{timeAgo(o.createdAt)} · {o.payment} · {money(o.total)}</small>
              {o.riderPay != null && o.status === 'delivered' && (() => {
                const st = riderPayState(o, hold)
                return <small className="rider-earn">💰 {money(o.riderPay)}{o.riderKm ? ` · ${km(o.riderKm)}` : ''} · {st === 'paid' ? '💸 Paid' : st === 'ready' ? '✅ Ready to pay' : `🔒 on hold till ${new Date(riderReadyAt(o, hold)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}</small>
              })()}
            </div>
          )
        })}
      </>
    )
  } else {
    body = (
      <>
        <h2 className="page-title">Profile</h2>
        <div className="card">
          <p><b>{user.name}</b> · {user.phone}</p>
          <p className="muted">Vehicle: {me.vehicleType} · {me.vehicleNumber}{me.license ? ` · DL ${me.license}` : ''}</p>
        </div>
        <RiderUpi me={me} />
        <RiderKyc me={me} />
        <FxSettings />
        <ChangePassword />
        <DeleteMyAccount phone={user.phone} />
        <LegalLinks />
      </>
    )
  }

  return (
    <>
      {popupOrder && <NewOrderPopup o={popupOrder} db={db} pos={pos} batch={active.length} onClose={() => setPopupId(null)} />}
      <main className="page">{body}</main>
      {me?.approved && (
        <BottomNav tab={tab} setTab={setTab} items={[
          ['home', '🛵', 'Deliveries'], ['history', '💰', 'Earnings'], ['profile', '👤', 'Profile'],
        ]} />
      )}
    </>
  )
}

// Full-screen "new order" card with a 30-second countdown, like Rapido.
// Accept takes the order; Skip (or time up) closes it — the order stays in
// the list below in case the rider changes their mind.
const POPUP_SECONDS = 30
function NewOrderPopup({ o, db, pos, batch = 0, onClose }) {
  const [left, setLeft] = useState(POPUP_SECONDS)
  const [busy, setBusy] = useState(false)
  const s = db.shops.find((x) => x.id === o.shopId)
  const toShop = pos && s ? distanceKm(pos.lat, pos.lng, s.lat, s.lng) : null
  const trip = s ? distanceKm(s.lat, s.lng, o.lat, o.lng) : null
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => {
      if (n <= 1) { clearInterval(t); setTimeout(() => close.current(), 0); return 0 }
      return n - 1
    }), 1000)
    return () => clearInterval(t)
  }, [o.id])
  async function accept() {
    stopRing()
    setBusy(true)
    const e = await acceptDelivery(o.id)
    setBusy(false)
    if (e) alert(e); else sfx.success()
    onClose()
  }
  return (
    <div className="order-popup" role="alertdialog" aria-label="New delivery order">
      <div className="order-popup-card">
        <div className="order-popup-ring">🔔</div>
        <h2>{batch > 0 ? '🧭 Order on your way!' : 'New delivery order!'}</h2>
        {batch > 0 && <small className="muted">Add to your trip · you have {batch}/{MAX_ORDERS} orders</small>}
        <div className="order-popup-timer"><i style={{ width: `${(left / POPUP_SECONDS) * 100}%` }} /></div>
        <small className="muted">{left}s to accept</small>
        <div className="order-popup-shop">
          <b>{s?.icon} {s?.name}</b>
          <small className="muted">{s?.address}</small>
        </div>
        <div className="job-meta">
          {o.riderPay != null && <span className="rider-earn">💰 మీకు {money(o.riderPay)}</span>}
          {toShop != null && <span>🛵→🏪 {km(toShop)}</span>}
          {trip != null && <span>🏪→🏠 {km(trip)}</span>}
          <span>{o.items.reduce((n, i) => n + i.qty, 0)} items</span>
          <span>{o.payment === 'COD' ? `💵 Collect ${money(o.total)}` : '✅ Prepaid'}</span>
        </div>
        <button className="btn primary block big" disabled={busy} onClick={accept}>{busy ? 'Accepting…' : '✅ Accept order'}</button>
        <button className="btn ghost block" onClick={() => { stopRing(); onClose() }}>Skip</button>
      </div>
    </div>
  )
}

function ActiveDelivery({ o, db, pos }) {
  const s = db.shops.find((x) => x.id === o.shopId)
  const c = db.users.find((u) => u.id === o.customerId)
  const atShop = ['accepted', 'packed'].includes(o.status)
  const [help, setHelp] = useState(false)
  const receiverPhone = /Receiver:[^·]*?([6-9]\d{9})/.exec(o.note || '')?.[1]
  const step = async (status, msg) => {
    if (msg && !confirm(msg)) return
    await setOrderStatus(o.id, status)
    if (status === 'delivered') sfx.success()
  }
  const target = atShop ? { lat: s?.lat, lng: s?.lng, address: s?.address } : { lat: o.lat, lng: o.lng, address: o.address }
  const dist = pos && target.lat != null ? distanceKm(pos.lat, pos.lng, target.lat, target.lng) : null
  return (
    <div className="card rider-active">
      <div className="row"><b>Order #{o.code}</b><StatusBadge s={o.status} /></div>
      <div className="rider-step">
        <small>{atShop ? 'STEP 1 · PICK UP FROM SHOP' : 'STEP 2 · DELIVER TO CUSTOMER'}</small>
        <b>{atShop ? `${s?.icon} ${s?.name}` : `🏠 ${c?.name || 'Customer'}`}</b>
        <p className="muted">{target.address}</p>
        {dist != null && <small>📍 {km(dist)} away</small>}
        <div className="actions">
          <a className="btn" href={navUrl(target.lat, target.lng, target.address)} target="_blank" rel="noreferrer">🧭 Navigate</a>
          <a className="btn" href={`tel:${atShop ? s?.phone : c?.phone}`}>📞 Call {atShop ? 'shop' : 'customer'}</a>
          {!atShop && receiverPhone && <a className="btn" href={`tel:${receiverPhone}`}>📞 Call receiver</a>}
        </div>
      </div>
      {o.note && <div className="rider-note">📝 <b>Customer note:</b> {o.note}</div>}
      <details>
        <summary>{o.items.reduce((n, i) => n + i.qty, 0)} items · {money(o.total)}</summary>
        {o.items.map((i) => <div key={i.productId} className="row"><small>{i.name}{i.unit ? ` (${i.unit})` : ''} × {i.qty}</small><small>{money(i.price * i.qty)}</small></div>)}
      </details>
      {o.payment === 'COD' && o.status !== 'delivered' && (
        o.feeStatus === 'due' && o.deliveryFee > 0
          ? <div className="warn">💵 Collect <b>{money(o.total - o.deliveryFee)}</b> cash for the shop + <b>{money(o.deliveryFee)}</b> delivery fee for Mee Bazar</div>
          : <div className="warn">💵 Collect <b>{money(o.total)}</b> cash from the customer</div>
      )}
      {atShop && o.status === 'accepted' && <small className="muted">Shop is packing. You can pick up once it's ready.</small>}
      {atShop && <button className="btn primary block" onClick={() => step('picked_up', o.status !== 'packed' ? 'Shop has not marked this packed yet. Picked up anyway?' : null)}>✅ Picked up from shop</button>}
      {o.status === 'picked_up' && <button className="btn primary block" onClick={() => step('out_for_delivery')}>🛵 Start delivery</button>}
      {o.status === 'out_for_delivery' && <FinishDelivery o={o} companyUpi={db.settings.companyUpiId} shop={db.shops.find((x) => x.id === o.shopId)} />}
      <RiderCancel o={o} atShop={atShop} />
      <small className="muted">{STATUS_LABEL[o.status]} · Problem? <a onClick={() => setHelp(true)}>💬 Message Mee Bazar</a></small>
      {help && <HelpChat order={o} shop={s} onClose={() => setHelp(false)} />}
    </div>
  )
}

// Finish the order at the customer's door. Cash-on-delivery orders are paid in
// 2 parts, never through the rider's pocket if possible:
//   1. items money -> the shop's own UPI (shop QR on this phone; the shop taps "Received")
//   2. delivery fee -> Mee Bazar's UPI (Mee Bazar QR on this phone)
// Cash only when the customer can't pay by UPI. Then the customer tells the 4-digit PIN.
function FinishDelivery({ o, companyUpi, shop }) {
  const [open, setOpen] = useState(false)
  const [pin, setPin] = useState('')
  const [fee, setFee] = useState(o.feeStatus === 'upi_claimed' ? 'upi' : null) // 'upi' | 'cash'
  const [items, setItems] = useState(o.itemsPay === 'upi_claimed' || o.itemsPay === 'confirmed' ? 'upi' : o.itemsPay === 'cash' ? 'cash' : null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const cod = o.payment === 'COD'
  const feeDue = cod && ['due', 'upi_claimed'].includes(o.feeStatus) && o.deliveryFee > 0
  const itemsAmount = feeDue ? o.total - o.deliveryFee : o.total
  const shopUpi = cod && isUpiId(shop?.upiId) ? shop.upiId : null
  const ownQr = shopQr(shopUpi, shop?.upiQr)
  const itemsChoice = cod ? (shopUpi ? items : 'cash') : null
  const feeChoice = feeDue ? (companyUpi ? fee : 'cash') : null
  const cash = (itemsChoice === 'cash' ? itemsAmount : 0) + (feeChoice === 'cash' ? o.deliveryFee : 0)
  const shopLink = shopUpi ? upiPayLink({ upiId: shopUpi, payeeName: shop?.name || 'Shop', amount: itemsAmount, orderId: o.code }) : null
  const feeLink = feeDue && companyUpi ? upiPayLink({ upiId: companyUpi, payeeName: 'Mee Bazar', amount: o.deliveryFee, orderId: o.code }) : null

  if (!open) return <button className="btn primary block" onClick={() => setOpen(true)}>🎉 Deliver — {cod ? 'collect payment & ' : ''}enter customer PIN</button>

  async function finish() {
    if (!/^\d{4}$/.test(pin)) return setErr('Enter the 4-digit PIN the customer tells you')
    if (cod && !itemsChoice) return setErr('Payment 1: did the customer pay the shop by UPI or cash?')
    if (feeDue && !feeChoice) return setErr('Payment 2: did the customer pay Mee Bazar by UPI or cash?')
    setBusy(true); setErr('')
    if (cod && itemsChoice && o.itemsPay !== 'confirmed') {
      const p = await setItemsPayment(o.id, itemsChoice === 'upi' ? 'upi_claimed' : 'cash')
      if (p.error) { setBusy(false); return setErr(p.error) }
    }
    const r = await deliverWithPin(o.id, pin, feeChoice)
    setBusy(false)
    if (r.error) { setErr(r.error); setPin(''); return }
    sfx.success()
  }

  return (
    <div className="finish-delivery">
      {cod && (
        <div className="fee-collect">
          <b>Payment 1 · {money(itemsAmount)} → {shop?.name || 'Shop'}</b>
          {shopLink ? (
            <>
              <small className="muted">Customer scans the shop's QR in any UPI app. Money goes straight to the shop.</small>
              <img src={upiQrImage(ownQr ? ownQr.raw : shopLink)} alt="Shop UPI QR" width={150} height={150} />
              {ownQr && <small>Scan chesaka <b>{money(itemsAmount)}</b> type cheyamani cheppandi</small>}
              <div className="chips">
                <button type="button" className={items === 'upi' ? 'active' : ''} onClick={() => setItems('upi')}>✅ Paid to shop by UPI</button>
                <button type="button" className={items === 'cash' ? 'active' : ''} onClick={() => setItems('cash')}>💵 Took cash</button>
              </div>
            </>
          ) : <small className="muted">This shop has no UPI yet: take cash and give it to the shop.</small>}
        </div>
      )}
      {feeDue && (
        <div className="fee-collect">
          <b>Payment 2 · {money(o.deliveryFee)} → Mee Bazar</b>
          {o.feeStatus === 'upi_claimed' && <small className="muted">✅ Customer says they already paid this in the app.</small>}
          {feeLink ? (
            <>
              <small className="muted">Customer scans Mee Bazar's QR. If they want to pay cash, take it and pay Mee Bazar later.</small>
              <img src={upiQrImage(feeLink)} alt="Mee Bazar UPI QR" width={150} height={150} />
              <div className="chips">
                <button type="button" className={fee === 'upi' ? 'active' : ''} onClick={() => setFee('upi')}>✅ Paid by UPI</button>
                <button type="button" className={fee === 'cash' ? 'active' : ''} onClick={() => setFee('cash')}>💵 Took cash</button>
              </div>
            </>
          ) : <small className="muted">Take it in cash and pay it to Mee Bazar.</small>}
        </div>
      )}
      {cod && cash > 0 && <div className="warn">💵 Cash to collect now: <b>{money(cash)}</b>{itemsChoice === 'cash' ? ` (give ${money(itemsAmount)} to the shop)` : ''}</div>}
      <label>Customer's delivery PIN
        <input className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={4} placeholder="• • • •" />
      </label>
      <small className="muted">The customer sees this PIN in their Mee Bazar order. Hand over the order only after they tell it.</small>
      {err && <small className="error-text">{err}</small>}
      <div className="actions">
        <button className="btn ghost" onClick={() => { setOpen(false); setErr('') }}>Back</button>
        <button className="btn primary" disabled={busy || pin.length !== 4} onClick={finish}>{busy ? 'Checking…' : '🎉 Confirm delivered'}</button>
      </div>
    </div>
  )
}


// Rider's UPI ID: Mee Bazar sends the earnings here after the hold days.
function RiderUpi({ me }) {
  const [upi, setUpi] = useState(me?.upiId || '')
  const [msg, setMsg] = useState('')
  async function save() {
    const r = await saveRiderUpi(upi)
    setMsg(r.error || 'Saved ✓')
  }
  return (
    <div className="card form">
      <b>💸 My UPI ID (for my earnings)</b>
      <small className="muted">Mee Bazar pays your delivery earnings to this UPI ID, a few days after each delivery.</small>
      <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="e.g. 9876543210@ybl" autoCapitalize="none" />
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <button className="btn primary" onClick={save} disabled={upi.trim() === (me?.upiId || '')}>Save</button>
    </div>
  )
}

const CANCEL_REASONS = ['Bike / vehicle problem', 'Phone / app problem', 'Shop closed or items not ready', 'Customer not reachable', 'Wrong address', 'Other']
// Technical problem: drop the order. Before pickup another rider gets it; after pickup it is cancelled.
function RiderCancel({ o, atShop }) {
  const [open, setOpen] = useState(false)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!open) return <button className="btn ghost block" onClick={() => setOpen(true)}>❌ Ee order cancel cheyandi (problem)</button>
  async function go() {
    if (!why) return setErr('Reason select cheyandi')
    setBusy(true); setErr('')
    const r = await riderDropOrder(o.id, why)
    setBusy(false)
    if (r.error) return setErr(r.error)
  }
  return (
    <div className="finish-delivery">
      <b>❌ Order cancel — enduku?</b>
      <div className="chips">{CANCEL_REASONS.map((x) => <button key={x} type="button" className={why === x ? 'active' : ''} onClick={() => setWhy(x)}>{x}</button>)}</div>
      <small className="muted">{atShop ? 'Order inko rider ki veltundi. Meeru next order teesukovochu.' : 'Items meeru teesukunnaru — order cancel avutundi. Items shop ki tirigi ivvandi.'}</small>
      {err && <small className="error-text">{err}</small>}
      <div className="actions">
        <button className="btn ghost" onClick={() => setOpen(false)}>Back</button>
        <button className="btn danger" disabled={busy} onClick={go}>{busy ? '…' : atShop ? 'Order vadileyandi' : 'Cancel order'}</button>
      </div>
    </div>
  )
}
