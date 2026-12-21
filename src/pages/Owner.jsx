import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import { OTC_ONLY } from '../platform'
import {
  useStore, CATEGORIES, updateShop, saveProduct, fetchCosts, deleteProduct, setOrderStatus, money, timeAgo, ORDER_STEPS, STATUS_LABEL, enableRiderPush, riderPushState,
  shopLink, upiQrImage, fetchShopPayouts, confirmUpiPayment, upiSplit,
  learnMaster, rejectOrder, prescriptionUrl, lookupMasterBarcode, offerMasterPhoto,
  setSelfDelivery, setShopSelfDeliveryToday, deliverWithPin, cancelOrderByShop,
  logoutOtherPhones, otherPhonesCount, OWNER_MAX_PHONES,
  shopConfirmItems, saveProductsBulk, updateProducts, repriceShoes,
} from '../store'
import { PeriodChips, inPeriod, summarize, paymentText, METHOD, fmtDate } from './reports'
import { StatusBadge, BottomNav, Stat, useShowMore, ShowMore } from './ui'
import Scanner, { lookupBarcode } from './Scanner'
import VideoItems from './VideoItems'
import MasterPicker from './MasterPicker'
import SizeInput from './SizeInput'
import ShopHours from './ShopHours'
import { todayText, nextOpen } from '../hours'
import { sizeIncomplete } from '../measure'
import UpiQr from './UpiQr'
import PotSizes from './PotSizes'
import { POT_INCHES, isPotItem, isSizedItem, splitPotName, inchUnit, parseInch } from '../pots'
import WeightRows from './WeightRows'
import ModelOptions from './ModelOptions'
import { brandsFor, isAccessory, brandOf, withBrand } from '../accessories'
import { isModelItem, hasModel, shopModels, modelRows, parseModel, sameModelPrice, shareModelEdit, isSmartphone, storageList, storageUnit } from '../phones'
import { isShoe, parseShoe, shoePlan, samePriced, emptyShoe, shareEdit } from '../footwear'
import ShoeOptions from './ShoeOptions'
import { gramsOf, isWeighed, sellsByWeight, weightPrice } from '../weights'
import { FISH_SIZES, FISH_PER, fishUnit, parseFishUnit, isFishItem } from '../fish'
import { NameSuggest, PhotoStrip } from './NameSuggest'
import { importPhoto, masterFor } from '../productInfo'
import FastScan from './FastScan'
import { useWallet, OwnerWallet } from './Wallet'
import { PushAsk, SoundAsk } from './alerts'
import { startRing, stopRing } from '../fx'
import { LegalLinks } from './Legal'
import { DeleteMyAccount, ChangePassword, FxSettings } from './Customer'
import { ShopProfileEditor, MultiPhotoPicker } from './ShopProfile'

// Short two-beep alert using the Web Audio API — no sound file to ship or load.
function playNewOrderBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const beep = (start, freq) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      osc.connect(gain); gain.connect(ctx.destination)
      gain.gain.setValueAtTime(0.2, ctx.currentTime + start)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + 0.25)
      osc.start(ctx.currentTime + start)
      osc.stop(ctx.currentTime + start + 0.25)
    }
    beep(0, 880); beep(0.3, 880)
  } catch { /* audio not available in this browser context — ignore */ }
}

const NEXT_LABEL = { placed: 'Accept Order', accepted: 'Mark Packed', packed: '🛵 Out for Delivery', out_for_delivery: 'Mark Delivered' }

// Shop delivers itself: open the customer's location in Google Maps (directions).
const navUrl = (lat, lng, address) => lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=two-wheeler`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || '')}`

export default function Owner({ user }) {
  const { db } = useStore()
  const [tab, setTab] = useState('orders')
  useEffect(() => { window.scrollTo(0, 0) }, [tab])
  const shop = db.shops.find((s) => s.id === user.shopId)

  // Hooks must run on every render regardless of which branch we return below
  // (e.g. admin approving the shop live, in another tab, re-renders this
  // same mounted component) — so newCount/useRef/useEffect live here, above
  // every early return, not after them.
  const orders = shop ? db.orders.filter((o) => o.shopId === shop.id) : []
  const newCount = orders.filter((o) => o.status === 'placed').length
  const prevNewCount = useRef(newCount)
  useEffect(() => {
    if (shop?.status === 'approved' && newCount > prevNewCount.current) playNewOrderBeep()
    prevNewCount.current = newCount
  }, [newCount, shop?.status])
  // Swiggy-partner style: a new order keeps ringing until the owner taps "View order".
  const [seenNew, setSeenNew] = useState(() => new Set())
  const unseen = shop?.status === 'approved' ? orders.filter((o) => o.status === 'placed' && !seenNew.has(o.id)) : []
  const ringing = unseen.length > 0
  useEffect(() => {
    if (ringing) startRing(); else stopRing()
    return () => stopRing()
  }, [ringing])
  const viewNew = () => { stopRing(); setSeenNew((s) => new Set([...s, ...unseen.map((o) => o.id)])); setTab('orders') }
  // Order alerts on this phone even when Mee Bazar is minimized.
  const [push, setPush] = useState(riderPushState())
  useEffect(() => { if (shop?.status === 'approved' && riderPushState() === 'granted') enableRiderPush().then(setPush) }, [shop?.status])

  if (!shop) return <main className="page"><div className="empty">Shop not found</div></main>

  if (shop.status !== 'approved') {
    return (
      <main className="page">
        <div className="card center">
          <div className="logo-big">{shop.status === 'pending' ? '⏳' : '⛔'}</div>
          <h2>{shop.name}</h2>
          {shop.status === 'pending'
            ? <p>Your shop is waiting for <b>Admin approval</b>. Once approved, customers can see your shop and place orders.</p>
            : <p>Your shop has been <b>blocked</b> by Admin. Please contact Mee Bazar support.</p>}
          {shop.status === 'pending' && <p className="muted">To get approved faster, add your shop photo, description and documents below and tap <b>Submit for verification</b>.</p>}
        </div>
        {shop.status === 'pending' && <ShopProfileEditor shop={shop} />}
      </main>
    )
  }

  return (
    <>
      <main className="page">
        {ringing && (
          <button className="new-order-alert" onClick={viewNew}>
            <span className="order-popup-ring">🔔</span>
            <span><b>New order{unseen.length > 1 ? `s (${unseen.length})` : ` #${unseen[0].code}`}!</b>
              <small>{unseen[0].items.reduce((n, i) => n + i.qty, 0)} items · {money(unseen[0].total)} · tap to view &amp; accept</small></span>
          </button>
        )}
        {push !== 'on' && <PushAsk push={push} setPush={setPush} />}
        <SoundAsk />
        <div className="owner-head">
          <div>
            <h2>{shop.icon} {shop.name}</h2>
            <small className="muted">{CATEGORIES.find((c) => c.id === shop.category)?.name} · {shop.address}</small>
          </div>
          <label className="switch-toggle">
            <input type="checkbox" checked={shop.on} onChange={(e) => updateShop(shop.id, { open: e.target.checked })} />
            <span className="slider" />
            <b>{shop.open ? 'OPEN' : 'CLOSED'}</b>
          </label>
        </div>
        {shop.pauseAt && shop.pauseAt <= Date.now() ? (
          <div className="warn">⛔ Mee Bazar commission baaki undi, anduke kotha orders aagipoyayi. Recharge cheyagane malli vastayi.
            {' '}<button className="link" onClick={() => setTab('dashboard')}>👛 Wallet open cheyandi</button></div>
        ) : shop.on && !shop.open && (
          <div className="note">🕒 Shop timings prakaram ippudu CLOSED{nextOpen(shop.hours) ? <> · <b>{nextOpen(shop.hours)}</b> ki open avutundi</> : null} ({todayText(shop.hours)}).
            {' '}<button className="link" onClick={() => setTab('shop')}>Timings marchandi</button></div>
        )}
        {tab === 'orders' && <Orders db={db} orders={orders} shop={shop} />}
        {tab === 'products' && <Products db={db} shop={shop} />}
        {tab === 'dashboard' && <Dashboard db={db} orders={orders} shop={shop} />}
        {tab === 'shop' && <><ShopHours key={shop.id} shop={shop} /><ShopSettings shop={shop} /><FxSettings /><ChangePassword /><LoginPhones /><DeleteMyAccount phone={user.phone} /><LegalLinks /></>}
      </main>
      <BottomNav tab={tab} setTab={setTab} items={[
        ['orders', '📥', `Orders${newCount ? ` (${newCount})` : ''}`], ['products', '📦', 'Products'], ['dashboard', '📊', 'Earnings'], ['shop', '⚙️', 'Shop'],
      ]} />
    </>
  )
}

function Orders({ db, orders, shop }) {
  const [filter, setFilter] = useState('active')
  const list = orders.filter((o) =>
    filter === 'active' ? !['delivered', 'cancelled', 'rejected'].includes(o.status) : ['delivered', 'cancelled', 'rejected'].includes(o.status))
  return (
    <>
      <SelfDeliveryToday shop={shop} />
      <div className="chips">
        <button className={filter === 'active' ? 'active' : ''} onClick={() => setFilter('active')}>Active</button>
        <button className={filter === 'past' ? 'active' : ''} onClick={() => setFilter('past')}>Completed</button>
      </div>
      {list.length === 0 && <div className="empty">No {filter} orders</div>}
      {list.map((o) => {
        const cust = db.users.find((u) => u.id === o.customerId)
        const i = ORDER_STEPS.indexOf(o.status)
        const upiCheck = o.payment === 'UPI' && o.paymentStatus === 'pending' && !['cancelled', 'rejected'].includes(o.status)
        const awaitingPay = (o.payment === 'RAZORPAY' && o.paymentStatus !== 'paid') || upiCheck
        // Direct UPI: the shop receives the items amount; the delivery fee went to Mee Bazar.
        const shopAmount = o.payment === 'UPI' ? upiSplit(o).shopAmount : o.total
        // Pay on delivery: the shop gets the items money; the delivery fee goes to Mee Bazar.
        const codItems = o.deliveryFee > 0 && !['none', 'to_shop'].includes(o.feeStatus) ? o.total - o.deliveryFee : o.total
        const rider = o.partnerId ? db.users.find((u) => u.id === o.partnerId) : null
        // Once a Mee Bazar rider takes the order, the rider app moves it on.
        const next = awaitingPay || i < 0 || (rider && i >= ORDER_STEPS.indexOf('packed')) ? null : ORDER_STEPS[i + 1]
        const shopToday = db.shops.find((s) => s.id === o.shopId)?.selfDeliveryUntil > Date.now()
        const selfDel = !rider && (o.selfDelivery || shopToday)
        return (
          <div key={o.id} className={'card order-card' + (o.status === 'placed' ? ' new' : '')}>
            <div className="row"><b>#{o.code}</b><StatusBadge s={o.status} /></div>
            <small className="muted">{timeAgo(o.createdAt)} · {o.payment === 'RAZORPAY' ? 'ONLINE' : o.payment}
              {o.payment === 'RAZORPAY' && (o.paymentStatus === 'paid' ? ' · ✅ Paid' : ' · ⏳ Waiting for customer payment')}
              {o.payment === 'UPI' && o.paymentStatus === 'paid' && ' · ✅ UPI received'}</small>
            <ul className="items">{o.items.map((it) => <li key={it.productId}>{it.emoji} {it.name} {it.unit && <b className="it-unit">{it.unit}</b>}{it.rx && <span className="rx-tag">℞</span>} × <b>{it.qty}</b> <span>{money(it.price * it.qty)}</span></li>)}</ul>
            {o.prescriptionPath && (OTC_ONLY
              ? <small className="note">℞ Prescription order · open www.meebazar.shop to view the prescription before you accept</small>
              : <PrescriptionBox order={o} />)}
            {o.rejectReason && <small className="note">❌ {o.rejectReason}</small>}
            <div className="row"><span>👤 {cust?.name} · 📞 {cust?.phone}</span><b>{money(shopAmount)}</b></div>
            {shopAmount !== o.total && <small className="muted">Customer paid you {money(shopAmount)} · delivery fee {money(o.total - shopAmount)} went to Mee Bazar</small>}
            <small className="muted">📍 {o.address}</small>
            {rider && <small className="rider-chip">🛵 Rider: <b>{rider.name}</b> · <a href={`tel:${rider.phone}`}>📞 {rider.phone}</a>{['accepted', 'packed'].includes(o.status) && ' · coming to pick up'}</small>}
            {selfDel && !['delivered', 'cancelled', 'rejected'].includes(o.status) && (
              <div className="self-del-box">
                <small className="note">🏪 Meere deliver chestunnaru · customer PIN tho finish cheyandi</small>
                <div className="actions">
                  <a className="btn primary" href={navUrl(o.lat, o.lng, o.address)} target="_blank" rel="noreferrer">📍 Customer location (Map)</a>
                  {cust?.phone && <a className="btn ghost" href={`tel:${cust.phone}`}>📞 Call customer</a>}
                </div>
              </div>
            )}
            {!rider && !selfDel && ['accepted', 'packed'].includes(o.status) && !awaitingPay && (
              <button className="btn block" onClick={() => confirm('Ee order meere deliver chestara? Riders ki vellaledu.') && setSelfDelivery(o.id, true)}>🛵 Nene deliver chestanu (rider vaddu)</button>
            )}
            {o.note && <small className="note">📝 {o.note}</small>}
            {o.payment === 'COD' && ['upi_claimed', 'not_received'].includes(o.itemsPay) && <ShopPayCheck o={o} amount={codItems} cust={cust} />}
            {o.payment === 'COD' && o.itemsPay === 'confirmed' && <small className="muted">✅ {money(codItems)} received in your UPI</small>}
            {o.payment === 'COD' && o.itemsPay === 'cash' && o.status === 'delivered' && <small className="muted">💵 Customer paid cash {money(codItems)}{o.partnerId ? ' to the rider — collect it from the rider' : ''}</small>}
            {upiCheck && (
              <div className="warn" style={{ marginTop: 8 }}>
                📱 Open your UPI app (GPay / PhonePe / bank SMS) and check: did <b>{money(shopAmount)}</b> come from {cust?.name || 'the customer'}?
                <div className="actions">
                  <button className="btn danger" onClick={() => confirm(`Not received ${money(shopAmount)}? This will reject the order.`) && confirmUpiPayment(o.id, false)}>❌ Not received</button>
                  <button className="btn primary" onClick={() => confirm(`Confirm you received ${money(shopAmount)} in your UPI?`) && confirmUpiPayment(o.id, true)}>✅ Received {money(shopAmount)}</button>
                </div>
              </div>
            )}
            {!rider && !awaitingPay && ['picked_up', 'out_for_delivery'].includes(o.status) && <OwnerFinish o={o} />}
            {['accepted', 'packed', 'picked_up', 'out_for_delivery'].includes(o.status) && <ShopCancel o={o} />}
            {next && next !== 'delivered' && (
              <div className="actions">
                {o.status === 'placed' && <button className="btn danger" onClick={() => confirm('Reject this order?') && setOrderStatus(o.id, 'rejected')}>Reject</button>}
                <button className="btn primary" onClick={() => setOrderStatus(o.id, next)}>{NEXT_LABEL[o.status]} →</button>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

// Shop login shared with workers: max 3 phones at once. The owner can log out
// every other phone (e.g. when a worker leaves) — then change the password too.
function LoginPhones() {
  const [n, setN] = useState(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { otherPhonesCount().then(setN) }, [])
  async function out() {
    if (!confirm('ఈ ఫోన్ తప్ప మిగతా అన్ని ఫోన్ల నుండి ఈ షాప్ లాగిన్ logout చేయాలా?')) return
    const r = await logoutOtherPhones()
    setMsg(r.error || `✓ ${r.count} ఫోన్లు logout అయ్యాయి`)
    setN(0)
  }
  return (
    <div className="card form">
      <b>📱 ఈ షాప్ లాగిన్ ఉన్న ఫోన్లు</b>
      <small className="muted">ఒకేసారి {OWNER_MAX_PHONES} ఫోన్లలో మాత్రమే (ఓనర్ + వర్కర్స్). ఇప్పుడు: ఈ ఫోన్{n ? ` + ఇంకా ${n}` : ''}.</small>
      <small className="muted">వర్కర్ మానేస్తే: ఇక్కడ logout చేసి, పైన పాస్‌వర్డ్ మార్చండి.</small>
      {n > 0 && <button className="btn ghost block" onClick={out}>🚪 మిగతా ఫోన్లన్నీ logout చేయి</button>}
      {msg && <small className={msg.startsWith('✓') ? 'muted' : 'error-text'}>{msg}</small>}
    </div>
  )
}

// Pay on delivery: the customer paid the items money to the shop's UPI. One click to confirm.
function ShopPayCheck({ o, amount, cust }) {
  const [busy, setBusy] = useState(false)
  async function answer(ok) {
    if (!ok && !confirm(`${money(amount)} రాలేదా? Mee Bazar కి తెలియజేస్తాం.`)) return
    setBusy(true)
    const r = await shopConfirmItems(o.id, ok)
    setBusy(false)
    if (r.error) alert(r.error)
  }
  if (o.itemsPay === 'not_received') return <div className="warn">⚠️ {money(amount)} రాలేదని చెప్పారు — Mee Bazar చెక్ చేస్తుంది. <button className="btn sm primary" disabled={busy} onClick={() => answer(true)}>ఇప్పుడు వచ్చింది ✅</button></div>
  return (
    <div className="warn pay-check">
      💰 Customer {cust?.name || ''} UPI లో <b>{money(amount)}</b> కట్టారు. మీ UPI app (GPay / PhonePe / bank SMS) లో చూసి నొక్కండి:
      <div className="actions">
        <button className="btn ghost" disabled={busy} onClick={() => answer(false)}>❌ రాలేదు</button>
        <button className="btn primary" disabled={busy} onClick={() => answer(true)}>✅ Received {money(amount)}</button>
      </div>
    </div>
  )
}

// "Today I deliver myself": new orders skip the riders till midnight.
function SelfDeliveryToday({ shop }) {
  if (!shop) return null
  const on = shop.selfDeliveryUntil > Date.now()
  return (
    <div className={'card self-del' + (on ? ' on' : '')}>
      <div className="row">
        <span><b>🛵 Ee roju nene deliver chestanu</b><small className="muted" style={{ display: 'block' }}>{on ? 'ON — ee roju orders riders ki vellavu. Meere deliver chesi customer PIN tho finish cheyandi.' : 'OFF — Mee Bazar riders deliver chestaru'}</small></span>
        <label className="switch-toggle"><input type="checkbox" checked={on} onChange={(e) => setShopSelfDeliveryToday(shop.id, e.target.checked)} /><span className="slider" /></label>
      </div>
    </div>
  )
}

const SHOP_CANCEL_REASONS = ['Item out of stock', 'Shop closing / power cut', 'Phone / app problem', 'Customer not reachable', 'Rider not coming', 'Other']
// Technical problem after accepting: cancel the order (customer sees the reason).
function ShopCancel({ o }) {
  const [open, setOpen] = useState(false)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open) return <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>❌ Cancel order</button>
  return (
    <div className="finish-delivery">
      <b>❌ Order cancel — enduku?</b>
      <div className="chips">{SHOP_CANCEL_REASONS.map((x) => <button key={x} type="button" className={why === x ? 'active' : ''} onClick={() => setWhy(x)}>{x}</button>)}</div>
      <small className="muted">Customer ki reason kanipistundi.{o.partnerId ? ' Rider ki kuda order cancel ayyindi ani vastundi.' : ''}</small>
      <div className="actions">
        <button className="btn ghost" onClick={() => setOpen(false)}>Back</button>
        <button className="btn danger" disabled={busy || !why} onClick={async () => { setBusy(true); await cancelOrderByShop(o.id, why); setBusy(false) }}>{busy ? '…' : 'Cancel order'}</button>
      </div>
    </div>
  )
}

// Shop delivers itself: finish at the customer's door with their 4-digit PIN.
function OwnerFinish({ o }) {
  const [open, setOpen] = useState(false)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!open) return <button className="btn primary block" onClick={() => setOpen(true)}>🎉 Delivered — customer PIN enter cheyandi</button>
  async function finish() {
    if (!/^\d{4}$/.test(pin)) return setErr('Customer cheppina 4-digit PIN type cheyandi')
    setBusy(true); setErr('')
    const r = await deliverWithPin(o.id, pin, null)
    setBusy(false)
    if (r.error) { setErr(r.error); setPin('') }
  }
  return (
    <div className="finish-delivery">
      {o.payment === 'COD' && <div className="warn">💵 Customer nunchi <b>{money(o.total)}</b> cash teesukondi</div>}
      <label>Customer delivery PIN
        <input className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="• • • •" />
      </label>
      {err && <small className="error-text">{err}</small>}
      <div className="actions">
        <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={finish}>{busy ? 'Checking…' : '✅ Delivered'}</button>
      </div>
    </div>
  )
}

// Rx order: the shop must look at the prescription before accepting, and can reject it.
function PrescriptionBox({ order }) {
  const [busy, setBusy] = useState(false)
  async function open() {
    setBusy(true)
    const url = await prescriptionUrl(order.prescriptionPath)
    setBusy(false)
    if (url) window.open(url, '_blank', 'noopener')
    else alert('Could not open the prescription. Please try again.')
  }
  async function reject() {
    if (!confirm('Reject this order because the prescription is not valid? The customer will see this reason.')) return
    await rejectOrder(order.id, 'Prescription not valid. Please order again with a clear, valid prescription from a doctor.')
  }
  return (
    <div className="warn rx-box">
      <div>℞ <b>Prescription attached</b> · check the doctor's name, date and medicines before you accept.</div>
      <small className="muted">ప్రిస్క్రిప్షన్ చూసి, సరిగ్గా ఉంటేనే ఆర్డర్ ఒప్పుకోండి.</small>
      <div className="actions">
        <button type="button" className="btn" onClick={open} disabled={busy}>📄 {busy ? 'Opening…' : 'View prescription'}</button>
        {order.status === 'placed' && <button type="button" className="btn danger" onClick={reject}>❌ Not valid</button>}
      </div>
    </div>
  )
}

const empty = { name: '', price: '', mrp: '', unit: '', emoji: '📦', barcode: '', images: [], type: '', description: '', stockQty: '', cost: '', offer: '' }

// Suggested product types per department (owner can type their own too).
export const PRODUCT_TYPES = {
  grocery: ['Rice & Atta', 'Dals & Pulses', 'Oils & Ghee', 'Masalas & Spices', 'Sugar, Salt & Jaggery', 'Dry Fruits', 'Snacks & Biscuits', 'Tea & Coffee', 'Instant Food', 'Cleaning', 'Personal Care', 'Baby Care'],
  supermarket: ['Staples', 'Snacks', 'Beverages', 'Dairy', 'Frozen', 'Home Care', 'Personal Care', 'Kitchen'],
  fruits: ['Fruits', 'Vegetables', 'Leafy Greens', 'Exotic', 'Herbs'],
  meat: ['Chicken', 'Natu Kodi & Others', 'Mutton', 'Mutton Parts', 'Fish', 'Prawns & Crabs', 'Dry Fish', 'Eggs'],
  dairy: ['Milk', 'Curd & Buttermilk', 'Paneer & Cheese', 'Butter & Ghee', 'Eggs'],
  bakery: ['Cakes', 'Breads', 'Puffs & Snacks', 'Cookies', 'Pastries'],
  sweets: ['Sweets', 'Namkeen', 'Dry Sweets', 'Bengali Sweets'],
  restaurant: ['Biryani', 'Meals', 'Starters', 'Curries', 'Breads', 'Tiffins', 'Beverages', 'Desserts'],
  medical: ['Medicines', 'Pain Relief', 'Cold & Cough', 'Vitamins', 'First Aid', 'Personal Care', 'Baby Care', 'Devices'],
  electronics: ['TV & Audio', 'Kitchen Appliances', 'Home Appliances', 'Accessories'],
  mobile: ['Smartphones', 'Chargers & Cables', 'Earphones', 'Covers & Guards', 'Power Banks'],
  clothing: ['Men', 'Women', 'Kids', 'Ethnic', 'Innerwear'],
  footwear: ['Men', 'Women', 'Kids', 'Sports', 'Slippers', 'Socks', 'Care'],
  opticals: ['Frames', 'Sunglasses', 'Reading Glasses', 'Computer Glasses', 'Lenses', 'Accessories'],
  stationery: ['Notebooks', 'Pens & Pencils', 'Art & Craft', 'Office', 'School Kits'],
  books: ['Textbooks', 'Competitive Exams', 'Novels', 'Children', 'Telugu Books'],
  pets: ['Dog Food', 'Cat Food', 'Bird & Fish Food', 'Treats', 'Toys & Accessories', 'Grooming', 'Pet Health'],
  aquarium: ['Fish', 'Tanks & Equipment', 'Food & Care', 'Decoration'],
  nursery: ['Flowering', 'Trees', 'Fruit & Kitchen', 'Indoor & Pooja', 'Pots & Garden'],
  sports: ['Cricket', 'Badminton', 'Football', 'Gym & Fitness', 'Yoga', 'Cycling', 'Sportswear'],
  toys: ['Soft Toys', 'Board Games', 'Puzzles', 'Remote Control', 'Dolls', 'Educational', 'Outdoor Play'],
  home_kitchen: ['Cookware', 'Pressure Cookers', 'Storage & Containers', 'Bottles & Tiffins', 'Cleaning', 'Home Decor', 'Bath'],
}

// Also used by the salesman app (starter = open the catalog starter pack first).
export function Products({ db, shop, starter = false, noVideo = false }) {
  const products = useMemo(() => db.products.filter((p) => p.shopId === shop.id), [db.products, shop.id])
  const [edit, setEdit] = useState(null)
  const [find, setFind] = useState('')
  const fq = find.trim().toLowerCase()
  const listed = fq
    ? products.filter((p) => p.name.toLowerCase().includes(fq) || (p.type || '').toLowerCase().includes(fq) || p.barcode === find.trim())
    : products
  const [limit, sentinel, more] = useShowMore(40, fq)
  const [scan, setScan] = useState(null) // null | 'find' (open/add product) | 'field' (fill barcode in form)
  const [hint, setHint] = useState('')
  const [video, setVideo] = useState(null) // null | 'video' | 'photos' (AI shelf scan)
  const [master, setMaster] = useState(starter && !db.products.some((p) => p.shopId === shop.id))
  const [fast, setFast] = useState(false)
  const [potBusy, setPotBusy] = useState(false)
  const [netErr, setNetErr] = useState('') // weak internet: shown next to Save, the typed form stays
  const formOpen = !!edit
  useEffect(() => { if (!formOpen) setNetErr('') }, [formOpen])
  const [photoBusy, setPhotoBusy] = useState(false)
  const [findPhoto, setFindPhoto] = useState(false)
  const [masterId, setMasterId] = useState(null) // master item the form was filled from (teach its photo)

  // The catalog already has a photo of an item with this very name: offer it, so nobody takes it again.
  const [catalog, setCatalog] = useState([])
  useEffect(() => { if (edit) masterFor(shop.category).then(setCatalog) }, [!edit, shop.category]) // eslint-disable-line react-hooks/exhaustive-deps
  const typed = (edit?.name || '').trim().toLowerCase()
  const inCatalog = typed ? catalog.find((m) => m.image && m.name.trim().toLowerCase() === typed) : null
  const catalogPhoto = inCatalog && !(edit.images || []).includes(inCatalog.image) ? inCatalog : null

  // Copy a web photo into our storage and put it first in the form's photos.
  async function addWebPhoto(url, forId) {
    setPhotoBusy(true)
    const r = await importPhoto(url)
    setPhotoBusy(false)
    if (r.error) return
    setEdit((e) => (e && (forId === undefined || e.barcode === forId) ? { ...e, images: [r.url, ...(e.images || []).filter((u) => u !== r.url)].slice(0, 3) } : e))
    return r.url
  }

  // Plants and pots: several sizes (inches) are added at once, each with its own price.
  const potHave = (name, n) => products.some((p) => p.name.trim().toLowerCase() === String(name || '').trim().toLowerCase() && (n ? parseInch(p.unit) === n : isPotItem(shop.category, name) && p.unit === '1 pc'))
  const potNew = !!edit && !edit.id && isSizedItem(shop.category, edit.name, edit.unit)
  const potSizes = potNew ? Object.entries(edit.potSizes || {}) : []

  // Vegetables and fruits: several weights (kg / grams) at once, each with its own price.
  // wtSizes = null: this item is sold by piece / bunch, so the usual price and size boxes show.
  const sameName = (p, name) => p.name.trim().toLowerCase() === String(name || '').trim().toLowerCase()
  const wtNew = !!edit && !edit.id && sellsByWeight(shop.category) && edit.wtSizes !== null
  const wtSizes = wtNew ? edit.wtSizes || { '1 kg': edit.price } : {}
  const wtList = Object.entries(wtSizes)
  const wtHave = (name, w) => products.some((p) => sameName(p, name) && gramsOf(p.unit) === gramsOf(w))
  const wtBase = (name) => products.find((p) => sameName(p, name) && gramsOf(p.unit))
  // Shoes, slippers, socks: all colours and sizes are added at once (src/footwear.js).
  const shoeNew = !!edit && !edit.id && isShoe(shop.category, edit.name)
  const shoe = edit?.shoe || emptyShoe
  const shoeDo = shoeNew ? shoePlan(shoe, { name: edit.name, price: edit.price, images: edit.images || [] }, products) : null
  const shoeList = shoeDo ? [...shoeDo.add, ...shoeDo.update] : []
  // Covers and tempered glass: all phone models are added at once (src/phones.js).
  const phoneNew = !!edit && !edit.id && isModelItem(shop.category, edit.name)
  const phones = phoneNew ? modelRows(edit.phones || {}, edit.price) : []
  const editedNow = edit?.id ? products.find((p) => p.id === edit.id) || edit : null
  const alike = !editedNow ? [] : parseShoe(edit.unit) ? samePriced(editedNow, products) : parseModel(editedNow.unit) ? sameModelPrice(editedNow, products) : []
  // A shoe saved without any colour or size ("1 pair"): they can still be added while editing it.
  const plainShoe = !!edit?.id && isShoe(shop.category, edit.name) && !parseShoe(edit.unit)
  const manySizes = potSizes.length > 1 || wtList.length > 1 || shoeList.length > 1 || phones.length > 1

  async function saveShoes() {
    if (!Object.keys(shoe.sizes).length) return alert('Sizes nokkandi (size lekapothe "Small / Big" lo Free nokkandi) · సైజులు నొక్కండి')
    if (shoeDo.ask) {
      document.getElementById('shoe-clash')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return alert(shoeDo.ask === 'model' ? 'Ee model peru already undi. Vere model name / number pettandi' : 'Ivi already mee shop lo unnayi. "Vere model" leda "Ade item, price marchu" okati nokkandi')
    }
    if (shoeList.some((r) => !(r.price > 0))) return alert('Price type cheyandi · ధర పెట్టండి')
    const one = shoeList.length === 1 // barcode belongs to one colour + size only
    const code = one ? (edit.barcode || '').trim() : ''
    if (code && products.some((p) => p.barcode === code)) return alert('Another product in your shop already has this barcode.')
    setPotBusy(true)
    if (Number(edit.mrp) && shoeList.some((x) => Number(edit.mrp) < x.price) && shoeList.every((x) => x.price === shoeList[0].price)) { setPotBusy(false); return alert('MRP cannot be less than the selling price') }
    let r = { ok: true }
    if (shoeDo.update.length) {
      const typed = Object.fromEntries(['offer', 'description', 'stockQty', 'cost'].filter((k) => String(edit[k] ?? '').trim()).map((k) => [k, edit[k]]))
      r = await repriceShoes(shoeDo.update, { mrp: edit.mrp, ...typed })
    }
    // The plain item itself becomes the first colour + size, so the customer does not see it twice.
    let add = shoeDo.add
    const plain = edit.plainId && products.find((p) => p.id === edit.plainId && !parseShoe(p.unit))
    if (!r.error && plain && add.length) {
      const x = add[0]
      r = await saveProduct({ id: plain.id, name: shoeDo.name, unit: x.unit, type: edit.type, description: edit.description, offer: edit.offer, images: x.images,
        price: x.price, mrp: Math.max(Number(edit.mrp) || 0, x.price), stockQty: edit.stockQty, cost: edit.cost }, true)
      add = add.slice(1)
    }
    if (!r.error && add.length) r = await saveProductsBulk(shop.id, add.map((x) => ({
      name: shoeDo.name, unit: x.unit, emoji: edit.emoji === '📦' ? '👟' : edit.emoji, type: edit.type, description: edit.description, offer: edit.offer,
      images: x.images, price: x.price, mrp: Math.max(Number(edit.mrp) || 0, x.price), barcode: code, stockQty: edit.stockQty, cost: edit.cost,
    })))
    setPotBusy(false)
    if (r.net) return setNetErr(r.error)
    if (r.error) return alert(r.error)
    if (masterId && shoeList[0].images[0]) offerMasterPhoto(masterId, shoeList[0].images[0])
    setEdit(null); setHint(''); setMasterId(null); setFindPhoto(false)
  }

  async function savePhones() {
    if (!phones.length) return alert('Phone model nokkandi (anni phones ki saripothe "All phones" nokkandi) · ఫోన్ మోడల్ ఎంచుకోండి')
    if (phones.some((r) => !(r.price > 0))) return alert('Price type cheyandi · ధర పెట్టండి')
    const dup = phones.find((r) => hasModel(products, edit.name, parseModel(r.unit)))
    if (dup) return alert(`${edit.name.trim()} ${dup.unit} already mee shop lo undi`)
    const one = phones.length === 1 // barcode belongs to one model only
    const code = one ? (edit.barcode || '').trim() : ''
    if (code && products.some((p) => p.barcode === code)) return alert('Another product in your shop already has this barcode.')
    if (one && Number(edit.mrp) && Number(edit.mrp) < phones[0].price) return alert('MRP cannot be less than the selling price')
    setPotBusy(true)
    const r = await saveProductsBulk(shop.id, phones.map((x) => ({
      name: edit.name.trim(), unit: x.unit, emoji: edit.emoji === '📦' ? '📱' : edit.emoji, type: edit.type || 'Covers & Guards', description: edit.description, offer: edit.offer,
      images: edit.images || [], price: x.price, mrp: Math.max(Number(edit.mrp) || 0, x.price), barcode: code, stockQty: edit.stockQty, cost: one ? edit.cost : '',
    })))
    setPotBusy(false)
    if (r.net) return setNetErr(r.error)
    if (r.error) return alert(r.error)
    if (masterId && (edit.images || [])[0]) offerMasterPhoto(masterId, edit.images[0])
    setEdit(null); setHint(''); setMasterId(null); setFindPhoto(false)
  }

  async function saveWeights() {
    if (!edit.name.trim()) return alert('Name is required')
    if (!wtList.length) return alert('Kg / Grams select cheyandi · కేజీ / గ్రాములు ఎంచుకోండి')
    if (wtList.some(([, p]) => !(Number(p) > 0))) return alert('Prathi kg / grams ki price type cheyandi · ప్రతి బరువుకి ధర పెట్టండి')
    const dup = wtList.find(([w]) => wtHave(edit.name, w))
    if (dup) return alert(`${edit.name.trim()} ${dup[0]} already mee shop lo undi`)
    const one = wtList.length === 1 // barcode, stock, cost and MRP belong to one weight only
    const code = one ? (edit.barcode || '').trim() : ''
    if (code && products.some((p) => p.barcode === code)) return alert('Another product in your shop already has this barcode.')
    if (one && Number(edit.mrp) && Number(edit.mrp) < Number(wtList[0][1])) return alert('MRP cannot be less than the selling price')
    setPotBusy(true)
    const r = await saveProductsBulk(shop.id, wtList.map(([w, p]) => ({
      name: edit.name.trim(), unit: w, emoji: edit.emoji, type: edit.type, description: edit.description, offer: edit.offer,
      images: edit.images || [], price: Number(p), mrp: one && Number(edit.mrp) ? Number(edit.mrp) : Number(p), barcode: code, stockQty: one ? edit.stockQty : '', cost: one ? edit.cost : '',
    })))
    setPotBusy(false)
    if (r.net) return setNetErr(r.error)
    if (r.error) return alert(r.error)
    if (masterId && (edit.images || [])[0]) offerMasterPhoto(masterId, edit.images[0])
    setEdit(null); setHint(''); setMasterId(null); setFindPhoto(false)
  }
  // "Add more weights" of an item already in the shop: 250 g, 500 g and 1 kg are filled in.
  function moreWeights() {
    const sizes = Object.fromEntries(['250 g', '500 g', '1 kg'].filter((w) => !wtHave(edit.name, w) && gramsOf(w) !== gramsOf(edit.unit)).map((w) => [w, weightPrice(edit.price, edit.unit, w)]))
    setEdit({ ...empty, at: edit.id, name: edit.name, emoji: edit.emoji, type: edit.type, images: edit.images || [], description: edit.description || '', wtSizes: sizes })
    setMasterId(null); setHint('Kg / grams, price check chesi Save nokkandi. Avasaram lenidi ✕ nokkandi.')
  }

  async function savePots() {
    if (potSizes.some(([, p]) => !(Number(p) > 0))) return alert('Prathi inches size ki price type cheyandi')
    const one = potSizes.length === 1 // barcode, stock and cost belong to one size only
    const code = one ? (edit.barcode || '').trim() : ''
    if (code && products.some((p) => p.barcode === code)) return alert('Another product in your shop already has this barcode.')
    setPotBusy(true)
    const r = await saveProductsBulk(shop.id, potSizes.map(([n, p]) => ({
      name: edit.name.trim(), unit: inchUnit(n), emoji: edit.emoji, type: edit.type || (isPotItem(shop.category, edit.name) ? 'Pots & Garden' : ''), description: edit.description, offer: edit.offer,
      images: edit.images || [], price: Number(p), mrp: Number(p), barcode: code, stockQty: one ? edit.stockQty : '', cost: one ? edit.cost : '',
    })))
    setPotBusy(false)
    if (r.net) return setNetErr(r.error)
    if (r.error) return alert(r.error)
    if (masterId && (edit.images || [])[0]) offerMasterPhoto(masterId, edit.images[0])
    setEdit(null); setHint(''); setMasterId(null); setFindPhoto(false)
  }

  async function pickSuggestion(x) {
    const pot = isSizedItem(shop.category, x.name, x.unit) ? splitPotName(x.name) : null
    setEdit((e) => ({
      ...e, name: pot ? pot.name : x.name, ...(pot ? { potSizes: pot.inch && !potHave(pot.name, pot.inch) ? { [pot.inch]: x.mrp ?? '' } : {} } : {}), unit: x.unit || e.unit, type: e.type || x.type || '', emoji: x.emoji || e.emoji,
      mrp: e.mrp || (x.mrp ?? ''), price: e.price || (x.mrp ?? ''),
      images: x.image ? [x.image, ...(e.images || []).filter((u) => u !== x.image)].slice(0, 3) : (e.images || []),
      barcode: e.barcode || x.barcode || '',
      ...(sellsByWeight(shop.category) && !e.id ? { wtSizes: isWeighed(shop.category, x.unit) && !x.barcode ? (wtHave(x.name, x.unit) ? {} : { [x.unit]: String(e.wtSizes?.[x.unit] || (x.mrp ?? '')) }) : null } : {}),
    }))
    setMasterId(x.masterId || null)
    setFindPhoto(!x.image && !x.webImage)
    if (x.webImage) await addWebPhoto(x.webImage)
  }

  async function onScan(code) {
    const mode = scan
    setScan(null)
    if (mode === 'field') {
      setEdit((e) => ({ ...e, barcode: code }))
      return
    }
    const found = products.find((p) => p.barcode === code)
    if (found) {
      const costs = await fetchCosts([found.id])
      setEdit({ ...found, stockQty: found.stockQty ?? '', cost: costs[found.id] ?? '' })
      setHint(`Found: ${found.name} — update price or stock and Save.`)
      return
    }
    setEdit({ ...empty, barcode: code, wtSizes: null })
    setMasterId(null); setFindPhoto(false)
    setHint('New barcode — looking up product name…')
    const m = await lookupMasterBarcode(code)
    if (m) {
      setEdit((e) => (e && e.barcode === code ? { ...e, name: e.name || m.name, unit: e.unit || m.unit, mrp: e.mrp || (m.mrp ?? ''), price: e.price || (m.mrp ?? ''), type: e.type || m.type, emoji: m.emoji || e.emoji, images: m.image ? [m.image] : (e.images || []) } : e))
      setHint('Filled from the Mee Bazar list — check the price and Save.')
      return
    }
    const info = await lookupBarcode(code)
    if (info) {
      setEdit((e) => (e && e.barcode === code ? { ...e, name: e.name || info.name, unit: e.unit || info.unit } : e))
      setHint(info.image ? 'Name and photo from the barcode — check them, add your price, and Save.' : 'Name filled from the barcode — check it, add your price, and Save.')
      if (info.image) await addWebPhoto(info.image, code)
    } else {
      setHint('New product — type the name and price, then Save.')
    }
  }

  async function save(e) {
    e.preventDefault()
    if (potBusy) return
    setNetErr('')
    if (wtNew) return saveWeights()
    if (shoeNew) return saveShoes()
    if (phoneNew) return savePhones()
    if (potSizes.length) return savePots()
    if (!edit.name || !edit.price) return alert('Name and price are required')
    if (sizeIncomplete(edit.unit)) return alert('Type the size number · సైజ్ number పెట్టండి')
    const code = (edit.barcode || '').trim()
    if (code && products.some((p) => p.barcode === code && p.id !== edit.id)) return alert('Another product in your shop already has this barcode.')
    if (Number(edit.mrp) && Number(edit.mrp) < Number(edit.price)) return alert('MRP cannot be less than the selling price')
    setPotBusy(true)
    const r = await saveProduct({ ...edit, barcode: code, shopId: shop.id, price: Number(edit.price), mrp: Number(edit.mrp || edit.price) }, true)
    setPotBusy(false)
    if (r?.net) return setNetErr(r.error)
    if (r?.error) return
    const before = edit.id && products.find((p) => p.id === edit.id)
    for (const { ids, ...change } of before ? [...shareEdit(before, edit, products), ...shareModelEdit(before, edit, products)] : []) await updateProducts(ids, change)
    if (before && edit.allSame && alike.length) {
      const now = { price: Number(edit.price), mrp: Number(edit.mrp || edit.price), offer: edit.offer || '', stockQty: edit.stockQty ?? '', description: edit.description || '' }
      const was = { price: before.price, mrp: before.mrp, offer: before.offer || '', stockQty: before.stockQty ?? '', description: before.description || '' }
      const change = Object.fromEntries(Object.entries(now).filter(([k, v]) => String(v) !== String(was[k])))
      if (change.price !== undefined) change.mrp = now.mrp
      if (Object.keys(change).length) await updateProducts(alike.map((x) => x.id), change)
    }
    // A new barcoded pack teaches the Mee Bazar barcode memory (next shop gets it filled).
    if (!edit.id && code) learnMaster(shop.category, { name: edit.name, unit: edit.unit, mrp: edit.mrp || edit.price, barcode: code, image: (edit.images || [])[0], emoji: edit.emoji, type: edit.type })
    // A catalog item that had no photo gets this one (first photo wins, for every shop).
    if (!edit.id && masterId && (edit.images || [])[0]) offerMasterPhoto(masterId, edit.images[0])
    setEdit(null); setHint(''); setMasterId(null); setFindPhoto(false)
  }

  // Editing opens right under that product, not at the top of the page.
  // Only a new product (or one that is not in the list on screen) uses the top.
  const editAt = edit ? edit.id || edit.at : null
  const inPlace = !!editAt && listed.slice(0, limit).some((p) => p.id === editAt)
  const lastAt = useRef(null)
  useEffect(() => {
    if (inPlace) {
      lastAt.current = editAt
      document.getElementById('pr-' + editAt)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else if (!editAt && lastAt.current) {
      // Saved or cancelled: the long form is gone, so stay at the same product.
      if (!edit) document.getElementById('pr-' + lastAt.current)?.scrollIntoView({ block: 'center' })
      lastAt.current = null
    }
  }, [inPlace, editAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const form = edit && (
    <form className="card form" onSubmit={save}>
      <h3>{edit.id ? 'Edit Product' : 'New Product'}</h3>
      {hint && <small className="note">{hint}</small>}
      <div className="grid2">
        <label className="span2">Name <small className="muted">(type 2–3 letters and pick)</small>
          <input value={edit.name} onChange={(e) => { setEdit({ ...edit, name: e.target.value }); setMasterId(null) }} placeholder="e.g. Basmati Rice" autoComplete="off" />
        </label>
        <div className="span2"><NameSuggest category={shop.category} value={edit.name} hide={!!edit.id} onPick={pickSuggestion} /></div>
        {potNew && (
          <div className="span2">
            <PotSizes sizes={edit.potSizes || {}} price={edit.price} have={(n) => potHave(edit.name, n)}
              onSizes={(sizes) => setEdit((e) => ({ ...e, potSizes: sizes }))} onPrice={(price) => setEdit((e) => ({ ...e, price, ...(isPotItem(shop.category, e.name) ? { unit: '1 pc' } : {}) }))} />
          </div>
        )}
        {wtNew && (
          <div className="span2 wt-box">
            <small>Kg / Grams — prathi daniki vere price · ప్రతి బరువుకి ధర</small>
            <WeightRows key={edit.at || 'new'} name={edit.name || 'Item'} sizes={wtSizes} base={wtBase(edit.name)} have={(w) => wtHave(edit.name, w)}
              onSizes={(sizes) => setEdit((e) => ({ ...e, wtSizes: sizes }))}
              onOther={() => setEdit((e) => ({ ...e, wtSizes: null, unit: '1 pc', price: '', mrp: '' }))} />
          </div>
        )}
        {!!edit && !edit.id && sellsByWeight(shop.category) && !wtNew && (
          <div className="span2"><button type="button" className="btn sm" onClick={() => setEdit((e) => ({ ...e, wtSizes: { '1 kg': e.price || '' } }))}>⚖️ Kg / Grams lo ammandi</button></div>
        )}
        {shoeNew && (
          <div className="span2">
            <ShoeOptions key={edit.at || 'new'} name={edit.name} value={shoe} price={edit.price} plan={shoeDo} products={products}
              onChange={(v) => setEdit((e) => ({ ...e, shoe: typeof v === 'function' ? v(e.shoe || emptyShoe) : v }))} />
          </div>
        )}
        {phoneNew && (
          <div className="span2">
            <ModelOptions key={edit.at || 'new'} name={edit.name} models={edit.phones || {}} price={edit.price} have={(m) => hasModel(products, edit.name, m)} mine={shopModels(products)}
              onChange={(phones) => setEdit((e) => ({ ...e, phones }))} />
          </div>
        )}
        {edit.id && isModelItem(shop.category, edit.name) && (
          <div className="span2">{parseModel(edit.unit) && <><b>📱 {edit.unit}</b><br /></>}
            <button type="button" className="btn sm" onClick={() => { setEdit({ ...empty, at: edit.id, name: edit.name, emoji: edit.emoji, type: edit.type, price: edit.price, mrp: edit.mrp, images: edit.images || [], description: edit.description || '', phones: {} }); setMasterId(null); setHint('Phone models nokki Save cheyandi.') }}>➕ Inko phone models add cheyandi</button>
            {alike.length > 0 && (
              <label className="check-row"><input type="checkbox" checked={!!edit.allSame} onChange={(e) => setEdit({ ...edit, allSame: e.target.checked })} /> Ikkada marchina price, MRP, offer, stock ₹{editedNow.price} unna migatha {alike.length} models ki kuda pettu · మిగతా {alike.length} కి కూడా ఇదే మార్పు</label>
            )}</div>
        )}
        {!edit.id && shop.category === 'footwear' && edit.name.trim().length < 2 && (
          <small className="note span2">🎨 Paina name type cheyandi. Ventane ikkada Colours, Sizes options vastayi · పేరు టైప్ చేస్తే రంగులు, సైజులు వస్తాయి</small>
        )}
        {plainShoe && (
          <div className="span2">
            <button type="button" className="btn sm" onClick={() => { setEdit({ ...empty, at: edit.id, plainId: edit.id, name: edit.name, emoji: edit.emoji, type: edit.type, price: edit.price, mrp: edit.mrp, images: edit.images || [], description: edit.description || '', offer: edit.offer || '', stockQty: edit.stockQty ?? '', cost: edit.cost ?? '', shoe: emptyShoe }); setMasterId(null); setHint('Colours, sizes nokki Save cheyandi. Ee item ke colours, sizes vastayi.') }}>🎨 Colours, sizes add cheyandi · రంగులు, సైజులు</button>
          </div>
        )}
        {edit.id && parseShoe(edit.unit) && (
          <div className="span2"><b>{edit.unit}</b><br />
            <button type="button" className="btn sm" onClick={() => { setEdit({ ...empty, at: edit.id, name: edit.name, emoji: edit.emoji, type: edit.type, price: edit.price, mrp: edit.mrp, images: edit.images || [], description: edit.description || '', shoe: emptyShoe }); setMasterId(null); setHint('Colours, sizes nokki price petti Save cheyandi. Vere model ayina ikkade add cheyochu.') }}>➕ Inko colour / size / model</button>
            {alike.length > 0 && (
              <label className="check-row"><input type="checkbox" checked={!!edit.allSame} onChange={(e) => setEdit({ ...edit, allSame: e.target.checked })} /> Ikkada marchina price, MRP, offer, stock ₹{products.find((p) => p.id === edit.id)?.price} unna migatha {alike.length} colours / sizes ki kuda pettu · మిగతా {alike.length} కి కూడా ఇదే మార్పు</label>
            )}</div>
        )}
        <label>Icon (emoji)<input value={edit.emoji} onChange={(e) => setEdit({ ...edit, emoji: e.target.value })} maxLength={4} /></label>
        {!potNew && !wtNew && <label>Selling Price ₹<input type="number" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></label>}
        {!potSizes.length && wtList.length < 2 && <label>MRP ₹<input type="number" value={edit.mrp} onChange={(e) => setEdit({ ...edit, mrp: e.target.value })} /></label>}
        {!wtNew && !shoeNew && !phoneNew && !(edit.id && parseShoe(edit.unit)) && (!potNew || (!potSizes.length && !isPotItem(shop.category, edit.name))) && <div className="span2"><SizeInput key={edit.id || 'new'} value={edit.unit} price={edit.price} onChange={(unit) => setEdit({ ...edit, unit })} /></div>}
        {edit.id && isWeighed(shop.category, edit.unit) && (
          <div className="span2"><button type="button" className="btn sm" onClick={moreWeights}>➕ Deenne inko kg / grams lo add cheyandi</button></div>
        )}
        {edit.id && isSizedItem(shop.category, edit.name, edit.unit) && (
          <div className="span2 fish-sizes">
            <small>Size (inches)</small>
            <div className="chips">
              {POT_INCHES.map((n) => <button type="button" key={n} className={parseInch(edit.unit) === n ? 'active' : ''} onClick={() => setEdit({ ...edit, unit: inchUnit(n) })}>{n} inch</button>)}
            </div>
            <button type="button" className="btn sm" onClick={() => { setEdit({ ...empty, at: edit.id, name: edit.name, emoji: edit.emoji, type: edit.type, images: edit.images || [], description: edit.description || '', potSizes: {} }); setMasterId(null); setHint('Inka unna inches nokki, okko daniki price pettandi.') }}>➕ Deenne inko inches lo add cheyandi</button>
          </div>
        )}
        {isAccessory(shop.category, edit.name, edit.type) && (edit.name || '').trim().length > 3 && (
          <div className="span2 fish-sizes">
            <small>🏷️ Brand nokkandi, perulo vastundi · బ్రాండ్ నొక్కండి</small>
            <div className="chips">
              {brandsFor(edit.name).map((b) => <button type="button" key={b} className={brandOf(edit.name) === b ? 'active' : ''} onClick={() => setEdit({ ...edit, name: withBrand(edit.name, b) })}>{b}</button>)}
            </div>
          </div>
        )}
        {isSmartphone(shop.category, edit.name, edit.type) && (
          <div className="span2 fish-sizes">
            <small>💾 RAM / Storage — okko daniki vere price aithe vere vere ga save cheyandi</small>
            <div className="chips">
              {storageList(edit.name).map((v) => <button type="button" key={v} className={edit.unit === storageUnit(v) ? 'active' : ''} onClick={() => setEdit({ ...edit, unit: storageUnit(v) })}>{storageUnit(v)}</button>)}
            </div>
          </div>
        )}
        <label>Type
          <input list="ptypes" value={edit.type || ''} onChange={(e) => setEdit({ ...edit, type: e.target.value })} placeholder="e.g. Rice & Atta" />
          <datalist id="ptypes">{(PRODUCT_TYPES[shop.category] || []).map((t) => <option key={t} value={t} />)}</datalist>
        </label>
        {!manySizes && <label>Quantity in shop (stock)<input type="number" min="0" value={edit.stockQty ?? ''} onChange={(e) => setEdit({ ...edit, stockQty: e.target.value })} placeholder="Leave empty if not counting" /></label>}
        <label>Offer (optional)<input value={edit.offer || ''} maxLength={40} onChange={(e) => setEdit({ ...edit, offer: e.target.value })} placeholder="e.g. Buy 2 get 1 free" /></label>
        {!manySizes && <label>Your cost price ₹ <small className="muted">(only you see this)</small><input type="number" min="0" value={edit.cost ?? ''} onChange={(e) => setEdit({ ...edit, cost: e.target.value })} /></label>}
        {!manySizes && <label>Barcode (optional)
          <span style={{ display: 'flex', gap: 6 }}>
            <input value={edit.barcode || ''} onChange={(e) => setEdit({ ...edit, barcode: e.target.value })} placeholder="Scan or type" inputMode="numeric" style={{ flex: 1 }} />
            <button type="button" className="btn sm" onClick={() => setScan('field')} aria-label="Scan barcode">📷</button>
          </span>
        </label>}
      </div>
      {isFishItem(shop.category, edit.type) && (() => {
        const f = parseFishUnit(edit.unit)
        const per = f?.per || 'pair', size = f?.size || ''
        return (
          <div className="fish-sizes">
            <small>Sold as · ఎలా అమ్ముతారు? Price changes with size — save each size separately · ప్రతి సైజ్‌కి వేరే ధర</small>
            <div className="chips">
              {FISH_PER.map(([id, en, te]) => <button type="button" key={id} className={f && per === id ? 'active' : ''} onClick={() => setEdit({ ...edit, unit: fishUnit(id, size) })}>{en} · {te}</button>)}
            </div>
            <div className="chips">
              {FISH_SIZES.map(([s, te]) => <button type="button" key={s} className={size === s ? 'active' : ''} onClick={() => setEdit({ ...edit, unit: fishUnit(per, size === s ? '' : s) })}>{s} · {te}</button>)}
            </div>
          </div>
        )
      })()}
      {shop.category === 'medical' && !OTC_ONLY && (
        <label className="check-row"><input type="checkbox" checked={!!edit.rxRequired} onChange={(e) => setEdit({ ...edit, rxRequired: e.target.checked })} />
          ℞ Needs a prescription (Schedule H / H1 medicine) <small className="muted">· ప్రిస్క్రిప్షన్ ఉంటేనే అమ్మాలి</small></label>
      )}
      <label>Description<textarea rows={3} maxLength={1000} value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} placeholder="Brand, quality, ingredients, how to use, pack details…" /></label>
      <b>Photos <small className="muted">(up to 3 — tap a photo to make it the cover)</small>{photoBusy && <small className="muted"> · ⏳ loading photo…</small>}</b>
      {!(edit.images || []).length && !photoBusy && edit.name.trim().length >= 3 && (
        findPhoto
          ? <PhotoStrip q={edit.name} onPhoto={(u) => { setEdit((e) => ({ ...e, images: [u, ...(e.images || [])].slice(0, 3) })); setFindPhoto(false) }} />
          : <button type="button" className="btn sm" onClick={() => setFindPhoto(true)}>🔍 Find photo online</button>
      )}
      {catalogPhoto && (
        <button type="button" className="btn block" onClick={() => { setEdit((e) => ({ ...e, images: [catalogPhoto.image, ...(e.images || [])].slice(0, 3) })); setFindPhoto(false) }} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={catalogPhoto.image} alt="" width={44} height={44} style={{ objectFit: 'cover', borderRadius: 8 }} /> Catalog lo photo undi. Idi vadandi, malli teeyakkarledu
        </button>
      )}
      {edit.id && parseShoe(edit.unit)?.colour && <small className="note" style={{ display: "block" }}>📷 Ee photo <b>{parseShoe(edit.unit).colour}</b> colour lo photo leni sizes annitiki veltundi · ఈ ఫోటో ఈ రంగులో ఫోటో లేని సైజులన్నిటికీ వెళ్తుంది</small>}
      <MultiPhotoPicker max={3} images={edit.images || []} onChange={(images) => setEdit((e2) => ({ ...e2, images }))} />
      {!potSizes.length && !wtNew && Number(edit.cost) > 0 && Number(edit.price) > 0 && (
        <small className="muted">Your margin: {money(Number(edit.price) - Number(edit.cost))} per unit ({Math.round(((Number(edit.price) - Number(edit.cost)) / Number(edit.price)) * 100)}%)</small>
      )}
      {netErr && <div className="warn" role="alert">📶 {netErr}</div>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => { setEdit(null); setHint('') }}>Cancel</button>
        <button className="btn primary" disabled={potBusy}>{potBusy ? 'Saving…' : netErr ? '🔄 మళ్ళీ Save' : manySizes ? `Save ${shoeList.length ? `${shoeList.length} items` : phones.length ? `${phones.length} models` : `${potSizes.length || wtList.length} sizes`}` : 'Save'}</button>
      </div>
    </form>
  )

  return (
    <>
      {scan && <Scanner title={scan === 'find' ? 'Scan product barcode' : 'Scan barcode'} onResult={onScan} onClose={() => setScan(null)} />}
      <div className="row">
        <h3 className="section-title">{products.length} Products</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn sm" onClick={() => { setMaster(true); setVideo(null); setFast(false); setEdit(null) }}>📚 Catalog</button>
          <button className="btn sm" onClick={() => { setFast(true); setMaster(false); setVideo(null); setEdit(null) }}>⚡ Fast scan</button>
          {!noVideo && <button className="btn sm" onClick={() => { setVideo('video'); setMaster(false); setFast(false); setEdit(null) }}>📹 Video</button>}
          <button className="btn sm" onClick={() => { setVideo('photos'); setMaster(false); setFast(false); setEdit(null) }}>🖼️ Photos</button>
          <button className="btn sm" onClick={() => setScan('find')}>📷 Scan</button>
          <button className="btn primary sm" onClick={() => { setEdit({ ...empty }); setHint(''); setMaster(false); setMasterId(null); setFindPhoto(false) }}>+ Add Product</button>
        </div>
      </div>
      {video && <VideoItems key={video} mode={video} shop={shop} existing={products} onClose={() => setVideo(null)} />}
      {master && <MasterPicker shop={shop} existing={products} starter={starter && products.length === 0} onClose={() => setMaster(false)} />}
      {fast && <FastScan shop={shop} existing={products} onClose={() => setFast(false)} />}
      {!video && !master && !fast && products.length === 0 && !edit && (
        <button className="card center" onClick={() => setMaster(true)}>
          <div className="logo-big">📚</div>
          <b>Pick items from the Mee Bazar catalog</b>
          <small className="muted">Common items for your shop type with names and photos — tick what you sell, check prices, done.</small>
        </button>
      )}
      {!noVideo && !video && !master && !fast && products.length === 0 && !edit && (
        <button className="card center" onClick={() => setVideo('video')}>
          <div className="logo-big">📹</div>
          <b>Add all your items in 2 minutes</b>
          <small className="muted">Record a video of your shelves — AI lists the items, you only type prices.</small>
        </button>
      )}
      {!inPlace && form}
      {products.length > 20 && (
        <div className="search"><span>🔍</span><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search your products" />{find && <button onClick={() => setFind('')}>✕</button>}</div>
      )}
      <div className="products">
        {listed.slice(0, limit).map((p) => (
          <Fragment key={p.id}>
          <div id={'pr-' + p.id} className={'product' + (p.inStock ? '' : ' oos') + (inPlace && editAt === p.id ? ' editing' : '')}>
            {p.images[0] ? <img className="p-img" src={p.images[0]} alt="" loading="lazy" /> : <div className="p-emoji">{p.emoji}</div>}
            <div className="p-info">
              <b>{p.name}</b>
              <small>{p.unit}{p.type ? ` · ${p.type}` : ''}{p.stockQty != null ? ` · ${p.stockQty} left` : ''}{p.barcode ? ` · ▌▌ ${p.barcode}` : ''}</small>
              {p.offer && <span className="offer-tag">🏷️ {p.offer}</span>}
              {p.rxRequired && <span className="rx-tag">℞ Prescription</span>}
              <div><span className="price">{money(p.price)}</span>{p.mrp > p.price && <s>{money(p.mrp)}</s>}</div>
            </div>
            <div className="p-actions">
              <label className="switch-toggle sm">
                <input type="checkbox" checked={p.inStock} onChange={(e) => saveProduct({ id: p.id, inStock: e.target.checked })} />
                <span className="slider" /><small>{p.inStock ? 'In stock' : 'Out'}</small>
              </label>
              <div>
                <button className="icon-btn" onClick={async () => { const c = await fetchCosts([p.id]); setEdit({ ...p, stockQty: p.stockQty ?? '', cost: c[p.id] ?? '' }); setHint('') }}>✏️</button>
                <button className="icon-btn" onClick={() => confirm(`Delete ${p.name}?`) && deleteProduct(p.id)}>🗑️</button>
              </div>
            </div>
          </div>
          {inPlace && editAt === p.id && form}
          </Fragment>
        ))}
      </div>
      <ShowMore shown={Math.min(limit, listed.length)} total={listed.length} sentinel={sentinel} more={more} />
    </>
  )
}

function Dashboard({ db, orders, shop }) {
  const [period, setPeriod] = useState('30d')
  const [method, setMethod] = useState('all')
  const [payouts, setPayouts] = useState(null)
  useEffect(() => { fetchShopPayouts(shop.id).then(setPayouts) }, [shop.id])
  const list = inPeriod(orders, period)
  const wallet = useWallet(db, shop.id)
  const sum = summarize(list, wallet.commissionOf)
  const shown = list.filter((o) => method === 'all' || (method === 'cash' ? o.payment === 'COD' : o.payment !== 'COD'))
  const [limit, sentinel, more] = useShowMore(20, `${period}|${method}`)
  const pay = payouts && !payouts.error ? payouts.rows.filter((p) => list.some((o) => o.id === p.order_id)) : null
  const sentToBank = pay ? pay.filter((p) => p.status === 'sent').reduce((s, p) => s + Number(p.amount), 0) : 0
  // Best sellers in this period (delivered orders only).
  const sold = new Map()
  for (const o of list.filter((x) => x.status === 'delivered')) for (const it of o.items) {
    const cur = sold.get(it.name) || { name: it.name, qty: 0, amount: 0 }
    cur.qty += it.qty; cur.amount += it.price * it.qty; sold.set(it.name, cur)
  }
  const top = [...sold.values()].sort((a, b) => b.amount - a.amount).slice(0, 5)
  const nameOf = (id) => (db.users.find((u) => u.id === id)?.name || 'Customer').split(' ')[0]
  return (
    <>
      <OwnerWallet db={db} shop={shop} wallet={wallet} />
      <PeriodChips value={period} onChange={setPeriod} />
      <div className="stats">
        <Stat icon="🧾" label="Orders" value={sum.orders} />
        <Stat icon="✅" label="Delivered" value={sum.delivered} tone="green" />
        <Stat icon="💰" label="Sales" value={money(sum.itemSales)} tone="orange" />
        <Stat icon="🏦" label="Your earnings" value={money(sum.shopShare)} tone="green" />
      </div>
      <div className="card bill">
        <div><span>Sales (delivered items)</span><span>{money(sum.itemSales)}</span></div>
        {sum.charged > 0 && <div><span>Mee Bazar commission</span><span>− {money(sum.charged)}</span></div>}
        <div className="total"><span>Your Earnings</span><span>{money(sum.shopShare)}</span></div>
        <div><span>Paid online / UPI</span><span>{money(sum.online)}</span></div>
        <div><span>Paid in cash</span><span>{money(sum.cash)}</span></div>
        {pay && pay.length > 0 && <div><span>Sent to your bank (Razorpay)</span><span>{money(sentToBank)}</span></div>}
      </div>

      {top.length > 0 && (
        <>
          <h3 className="section-title">Best sellers</h3>
          <div className="card">
            {top.map((t) => <div key={t.name} className="row"><span>{t.name} <small className="muted">× {t.qty}</small></span><b>{money(t.amount)}</b></div>)}
          </div>
        </>
      )}

      <h3 className="section-title">Transactions <small>· {shown.length}</small></h3>
      <div className="chips">
        {[['all', 'All'], ['online', 'Online / UPI'], ['cash', 'Cash']].map(([k, l]) => <button key={k} className={method === k ? 'active' : ''} onClick={() => setMethod(k)}>{l}</button>)}
      </div>
      {shown.length === 0 && <div className="empty">No orders in this period</div>}
      <div className="card tx-list">
        {shown.slice(0, limit).map((o) => {
          const share = o.status === 'delivered' ? o.itemTotal - wallet.commissionOf(o).charged : 0
          const po = pay?.find((p) => p.order_id === o.id)
          return (
            <div key={o.id} className="tx-row">
              <span className="tx-main">
                <b>#{o.code} · {nameOf(o.customerId)}</b>
                <small className="muted">{fmtDate(o.createdAt)} · {o.items.reduce((n, i) => n + i.qty, 0)} items · {METHOD[o.payment] || o.payment} · {paymentText(o)}{po ? ` · bank: ${po.status === 'sent' ? 'sent' : po.status.replace('_', ' ')}` : ''}</small>
              </span>
              <span className="tx-amt">
                <b>{money(o.itemTotal)}</b>
                <small>{o.status === 'delivered' ? <span className="tx-paid">You get {money(share)}</span> : <StatusBadge s={o.status} />}</small>
              </span>
            </div>
          )
        })}
      </div>
      <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} sentinel={sentinel} more={more} />
    </>
  )
}

function ShopSettings({ shop }) {
  const [f, setF] = useState({
    name: shop.name, address: shop.address, phone: shop.phone, eta: shop.eta, icon: shop.icon, category: shop.category,
    notice: shop.notice || '',
  })
  const [saved, setSaved] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <>
    <div className="card form">
      <h3>Shop Details</h3>
      <div className="grid2">
        <label>Shop Name<input value={f.name} onChange={set('name')} /></label>
        <label>Icon<input value={f.icon} onChange={set('icon')} maxLength={4} /></label>
        <label>Category
          <select value={f.category} onChange={set('category')}>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </label>
        <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
        <label>Delivery time (min)<input type="number" value={f.eta} onChange={set('eta')} /></label>
      </div>
      <label>
        Note for customers (shown on top of your shop)
        <input value={f.notice} onChange={set('notice')} maxLength={120} placeholder="e.g. 🎉 Sankranti offer: 10% off on all sweets · Closed on Sunday" />
      </label>
      <button className="btn primary" onClick={() => { updateShop(shop.id, { ...f, eta: Number(f.eta) }); setSaved(true); setTimeout(() => setSaved(false), 1500) }}>
        {saved ? 'Saved ✓' : 'Save Changes'}
      </button>
    </div>
    <div className="card form">
      <UpiQr shopName={shop.name} upiId={shop.upiId || ''} upiQr={shop.upiQr} onSave={(v) => updateShop(shop.id, v)} />
      <small className="muted">
        Customers paying by UPI will see this QR — money goes straight to your account, Mee Bazar never touches it.
      </small>
      <ShopQr shop={shop} />
    </div>
    <ShopProfileEditor shop={shop} />
    </>
  )
}

// Printable QR poster: customers scan it with any phone camera to open this shop.
function ShopQr({ shop }) {
  const link = shopLink(shop.id)
  const [copied, setCopied] = useState(false)
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: shop.name, text: `Order from ${shop.name} on Mee Bazar`, url: link })
      else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }
    } catch { /* user cancelled share */ }
  }
  return (
    <>
      <h3 style={{ marginTop: 24 }}>Shop QR Poster</h3>
      <small className="muted">Print this and stick it at your counter. Customers scan it with their phone camera to open your shop and order.</small>
      <div className="qr-poster">
        <div className="qr-brand">🛍️ Mee Bazar</div>
        <b className="qr-shop">{shop.icon} {shop.name}</b>
        <img src={upiQrImage(link, 400)} alt={`QR code for ${shop.name}`} width={220} height={220} />
        <div className="qr-cta">Scan to order · Home delivery</div>
        <small className="qr-link">{link}</small>
      </div>
      <div className="actions">
        <button type="button" className="btn ghost" onClick={share}>{copied ? 'Link copied ✓' : 'Share link'}</button>
        <button type="button" className="btn primary" onClick={() => window.print()}>🖨️ Print poster</button>
      </div>
    </>
  )
}
