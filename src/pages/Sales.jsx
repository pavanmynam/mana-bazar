import { useEffect, useMemo, useState } from 'react'
import { useStore, CATEGORIES, onboardShop, fetchMySales, reloadData, updateShop } from '../store'
import { StatusBadge, BottomNav, Stat } from './ui'
import { Products } from './Owner'

// Salesman app (/sales): the salesman goes to a shop and, with the owner,
// 1. creates the owner's login + shop (owner types their own password),
// 2. adds items: ⭐ starter pack from the catalog, ⚡ fast barcode scan, 📹 shelf video,
// 3. sets prices with one rule (MRP or MRP − x %),
// 4. hands over: the owner logs in at meebazar.shop/partner.
// For 7 days the salesman can still fix that shop's items; after that only the owner.
const EDIT_DAYS = 7
const dayKey = (t) => new Date(t).toDateString()

export default function Sales({ user }) {
  const { db } = useStore()
  const [tab, setTab] = useState('home')
  const [me, setMe] = useState(null)
  const [open, setOpen] = useState(null) // { id, starter }
  useEffect(() => { fetchMySales().then(setMe) }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [tab, open])

  const mine = useMemo(() => db.shops.filter((s) => s.onboardedBy === user.id).sort((a, b) => b.createdAt - a.createdAt), [db.shops, user.id])

  if (!me) return <main className="page"><div className="empty">Loading…</div></main>
  if (me.error) return <main className="page"><div className="error">{me.error}</div></main>
  if (!me.staff?.active) return <main className="page"><div className="empty">Your salesman access is paused. Please contact Mee Bazar admin.</div></main>

  const shop = open && mine.find((s) => s.id === open.id)
  let body
  if (shop) body = <ShopDetail db={db} shop={shop} starter={open.starter} back={() => setOpen(null)} />
  else if (tab === 'new') body = <NewShop onDone={(id) => { setTab('home'); setOpen({ id, starter: true }) }} />
  else body = <Home db={db} mine={mine} target={me.staff.target_shops} openShop={(id) => setOpen({ id, starter: false })} newShop={() => setTab('new')} />

  return (
    <>
      <main className="page">{body}</main>
      <BottomNav tab={shop ? '' : tab} setTab={(t) => { setOpen(null); setTab(t) }} items={[
        ['home', '🏠', 'My shops'], ['new', '➕', 'New shop'],
      ]} />
    </>
  )
}

function Home({ db, mine, target, openShop, newShop }) {
  const today = dayKey(Date.now())
  const todays = mine.filter((s) => dayKey(s.createdAt) === today)
  const live = mine.filter((s) => s.status === 'approved')
  const items = (id) => db.products.filter((p) => p.shopId === id).length
  return (
    <>
      <h2 className="page-title">🧑‍💼 Salesman</h2>
      <div className="stats">
        <Stat icon="📅" label="Today" value={todays.length} tone="green" />
        <Stat icon="🏪" label={target ? `Total (target ${target})` : 'Total shops'} value={mine.length} />
        <Stat icon="✅" label="Live" value={live.length} />
      </div>
      <button className="btn primary block big" onClick={newShop}>➕ New shop onboard cheyandi</button>
      <h3 className="section-title">My shops <small>· {mine.length}</small></h3>
      {mine.length === 0 && <div className="empty">Inka shops levu. Shop ki velli "New shop" press cheyandi.</div>}
      {mine.map((s) => {
        const c = CATEGORIES.find((x) => x.id === s.category)
        const n = items(s.id)
        return (
          <button key={s.id} className="card sales-shop" onClick={() => openShop(s.id)}>
            <div className="row"><b>{c?.icon || s.icon} {s.name}</b><StatusBadge s={s.status} /></div>
            <small className="muted">{c?.name} · 📞 {s.phone} · {new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>
            <small className={n ? 'muted' : 'error-text'}>{n ? `📦 ${n} items` : '⚠️ No items yet — tap to add'}</small>
          </button>
        )
      })}
    </>
  )
}

function NewShop({ onDone }) {
  const [f, setF] = useState({ ownerName: '', phone: '', password: '', shopName: '', category: CATEGORIES[0]?.id || 'grocery', address: '', upi: '', lat: null, lng: null })
  const [showPw, setShowPw] = useState(false)
  const [gps, setGps] = useState('') // '' | 'getting' | 'ok' | error text
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  function locate() {
    if (!navigator.geolocation) return setGps('GPS not available on this phone')
    setGps('getting')
    navigator.geolocation.getCurrentPosition(
      (p) => { setF((x) => ({ ...x, lat: p.coords.latitude, lng: p.coords.longitude })); setGps('ok') },
      () => setGps('Location permission ivvandi, shop lopala nunchoni malli try cheyandi'),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  async function submit(e) {
    e.preventDefault()
    if (f.lat == null) return setErr('Shop lopala nunchoni 📍 location press cheyandi')
    setErr(''); setBusy(true)
    const r = await onboardShop({ ...f, phone: f.phone.replace(/\D/g, '') })
    setBusy(false)
    if (r.error) return setErr(r.error)
    onDone(r.shopId)
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>➕ New shop</h3>
      <small className="note">Shop owner pakkane undali. Password <b>owner tho ne type</b> cheyinchandi — meeru chudakandi.</small>
      <label>Owner name<input value={f.ownerName} onChange={set('ownerName')} required /></label>
      <label>Owner mobile number<input value={f.phone} onChange={set('phone')} inputMode="numeric" maxLength={14} placeholder="10-digit mobile" required /></label>
      <label>Owner password <small className="muted">(owner type cheyali · min 6)</small>
        <span style={{ display: 'flex', gap: 6 }}>
          <input type={showPw ? 'text' : 'password'} value={f.password} onChange={set('password')} minLength={6} autoComplete="new-password" required style={{ flex: 1 }} />
          <button type="button" className="btn sm" onClick={() => setShowPw(!showPw)}>{showPw ? '🙈' : '👁️'}</button>
        </span>
      </label>
      <label>Shop name<input value={f.shopName} onChange={set('shopName')} required /></label>
      <label>Shop category
        <select value={f.category} onChange={set('category')}>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </label>
      <label>Shop address<textarea rows={2} value={f.address} onChange={set('address')} placeholder="Door no, street, area, landmark" required /></label>
      <button type="button" className={'btn block' + (gps === 'ok' ? '' : ' primary')} onClick={locate} disabled={gps === 'getting'}>
        {gps === 'getting' ? '📍 Getting location…' : gps === 'ok' ? '✅ Shop location saved (tap to update)' : '📍 Shop location (shop lopala nunchoni press cheyandi)'}
      </button>
      {gps && gps !== 'ok' && gps !== 'getting' && <small className="error-text">{gps}</small>}
      <label>Owner UPI ID <small className="muted">(optional · PhonePe / GPay)</small><input value={f.upi} onChange={set('upi')} placeholder="name@ybl" autoCapitalize="none" /></label>
      {err && <small className="error-text">{err}</small>}
      <button className="btn primary block big" disabled={busy}>{busy ? 'Creating…' : '✅ Create shop & add items'}</button>
    </form>
  )
}

function ShopDetail({ db, shop, starter, back }) {
  const c = CATEGORIES.find((x) => x.id === shop.category)
  const canEdit = Date.now() - shop.createdAt < EDIT_DAYS * 86400000
  const n = db.products.filter((p) => p.shopId === shop.id).length
  const [upi, setUpi] = useState(shop.upiId || '')
  return (
    <>
      <button className="btn ghost sm" onClick={() => { reloadData(); back() }}>← My shops</button>
      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>{c?.icon || shop.icon} {shop.name}</h3><StatusBadge s={shop.status} /></div>
        <small className="muted">{c?.name} · 📞 {shop.phone} · 📦 {n} items</small>
        <small className="muted">{shop.address}</small>
        {shop.status !== 'approved' && <small className="note">Mee Bazar admin approve chesaka customers ki kanipistundi.</small>}
      </div>
      {canEdit ? (
        <>
          <div className="card form">
            <label>Owner UPI ID
              <span style={{ display: 'flex', gap: 6 }}>
                <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@ybl" autoCapitalize="none" style={{ flex: 1 }} />
                <button type="button" className="btn sm" disabled={upi.trim() === (shop.upiId || '')} onClick={() => updateShop(shop.id, { upiId: upi.trim() })}>Save</button>
              </span>
            </label>
          </div>
          <Products db={db} shop={shop} starter={starter} />
        </>
      ) : <div className="empty">Ee shop onboard chesi {EDIT_DAYS} rojulu ayyindi. Ippudu items owner matrame marchagalaru.</div>}
      <div className="card">
        <b>🤝 Owner ki handover</b>
        <ol className="sales-steps">
          <li>Owner phone lo <b>meebazar.shop/partner</b> open cheyinchandi.</li>
          <li>Owner mobile number + owner type chesina password tho login.</li>
          <li><b>Notifications Allow</b> cheyinchi, order sound test cheyandi.</li>
          <li>Order vaste: <b>Accept</b> → items pack ayyaka <b>Packed</b>. Stock lekapothe item switch off.</li>
          <li>Shop QR poster shop lo pettandi.</li>
        </ol>
      </div>
    </>
  )
}
