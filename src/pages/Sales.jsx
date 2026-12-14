import { useEffect, useMemo, useState } from 'react'
import { useStore, CATEGORIES, onboardShop, fetchMySales, reloadData, updateShop, fetchSalesShopOrders, salesResetOwnerPassword, uploadKycDoc } from '../store'
import { PhotoPicker, SalesShopDocs, DocSourceButtons, requiredDocs, docLabel, DOC_TYPES, DocYesNo, noDoc, uploadedDocs, docKey } from './ShopProfile'
import { shopReadiness } from '../shopReady'
import { StatusBadge, BottomNav, Stat } from './ui'
import { Products } from './Owner'

// Salesman app (/sales): the salesman goes to a shop and, with the owner,
// 1. creates the owner's login + shop (owner types their own password),
// 2. adds items: ⭐ starter pack from the catalog, ⚡ fast barcode scan, 📹 shelf video,
// 3. sets prices with one rule (MRP or MRP − x %),
// 4. hands over: the owner logs in at meebazar.shop/partner.
// For 30 days the salesman can still fix that shop (and again whenever admin unlocks it).
const EDIT_DAYS = 30
const dayKey = (t) => new Date(t).toDateString()

export default function Sales({ user }) {
  const { db } = useStore()
  const [tab, setTab] = useState('home')
  const [me, setMe] = useState(null)
  const [open, setOpen] = useState(null) // { id, starter }
  const [orders, setOrders] = useState({}) // shopId -> { today, todayDelivered, total, delivered }
  useEffect(() => { fetchMySales().then(setMe) }, [])
  useEffect(() => {
    const load = () => fetchSalesShopOrders().then(setOrders)
    load()
    const t = setInterval(load, 60000)
    return () => clearInterval(t)
  }, [tab, open])
  useEffect(() => { window.scrollTo(0, 0) }, [tab, open])

  const mine = useMemo(() => db.shops.filter((s) => s.onboardedBy === user.id).sort((a, b) => b.createdAt - a.createdAt), [db.shops, user.id])

  if (!me) return <main className="page"><div className="empty">Loading…</div></main>
  if (me.error) return <main className="page"><div className="error">{me.error}</div></main>
  if (!me.staff?.active) return <main className="page"><div className="empty">Your BDM access is paused. Please contact Mee Bazar admin.</div></main>

  const shop = open && mine.find((s) => s.id === open.id)
  let body
  if (open && !shop) body = <div className="card center"><div className="logo-big">✅</div><h3>Shop created!</h3><p className="muted">Opening…</p></div>
  else if (shop) body = <ShopDetail db={db} shop={shop} orders={orders[shop.id]} starter={open.starter} back={() => setOpen(null)} />
  else if (tab === 'new') body = <NewShop onDone={(id) => { setTab('home'); setOpen({ id, starter: true }) }} />
  else body = <Home db={db} mine={mine} orders={orders} target={me.staff.target_shops} openShop={(id) => setOpen({ id, starter: false })} newShop={() => setTab('new')} />

  return (
    <>
      <main className="page">{body}</main>
      <BottomNav tab={shop ? '' : tab} setTab={(t) => { setOpen(null); setTab(t) }} items={[
        ['home', '🏠', 'My shops'], ['new', '➕', 'New shop'],
      ]} />
    </>
  )
}

function Home({ db, mine, orders, target, openShop, newShop }) {
  const today = dayKey(Date.now())
  const todays = mine.filter((s) => dayKey(s.createdAt) === today)
  const live = mine.filter((s) => s.status === 'approved')
  const items = (id) => db.products.filter((p) => p.shopId === id).length
  const noOrder = live.filter((s) => !orders[s.id]?.today).length
  return (
    <>
      <h2 className="page-title">🧑‍💼 BDM</h2>
      <div className="stats">
        <Stat icon="📅" label="Today" value={todays.length} tone="green" />
        <Stat icon="🏪" label={target ? `Total (target ${target})` : 'Total shops'} value={mine.length} />
        <Stat icon="✅" label="Live" value={live.length} />
        <Stat icon="📦" label="Orders today" value={mine.reduce((n, s) => n + (orders[s.id]?.today || 0), 0)} tone={noOrder ? 'orange' : 'green'} />
      </div>
      {noOrder > 0 && <small className="error-text">⚠️ {noOrder} live shop{noOrder > 1 ? 's' : ''} got no order today</small>}
      <button className="btn primary block big" onClick={newShop}>➕ New shop onboard cheyandi</button>
      <h3 className="section-title">My shops <small>· {mine.length}</small></h3>
      {mine.length === 0 && <div className="empty">Inka shops levu. Shop ki velli "New shop" press cheyandi.</div>}
      {mine.map((s) => {
        const c = CATEGORIES.find((x) => x.id === s.category)
        const n = items(s.id)
        const o = orders[s.id]
        const rd = shopReadiness(s, n, { licence: false })
        return (
          <button key={s.id} className="card sales-shop" onClick={() => openShop(s.id)}>
            <div className="row"><b>{c?.icon || s.icon} {s.name}</b><StatusBadge s={s.status} /></div>
            <small className="muted">{c?.name} · 📞 {s.phone} · {new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>
            <small className={n ? 'muted' : 'error-text'}>{n ? `📦 ${n} items` : '⚠️ No items yet — tap to add'}</small>
            {s.status === 'approved'
              ? <small className={o?.today ? 'muted' : 'error-text'}>🧾 Today {o?.today || 0} order{o?.today === 1 ? '' : 's'} ({o?.todayDelivered || 0} delivered) · total {o?.total || 0}</small>
              : !rd.ready && <small className="error-text">Missing: {rd.missing.map((c) => c.label).join(', ')}</small>}
          </button>
        )
      })}
    </>
  )
}

function NewShop({ onDone }) {
  const [f, setF] = useState({ ownerName: '', phone: '', password: '', shopName: '', category: CATEGORIES[0]?.id || 'grocery', address: '', upi: '', lat: null, lng: null, photoUrl: '', kycDocs: [] })
  const [docType, setDocType] = useState('owner_id')
  const [docBusy, setDocBusy] = useState(false)
  const needDocs = requiredDocs(f.category).filter((t) => !f.kycDocs.some((d) => d.type === t))
  // Documents upload right away (BDM's private folder) so "Create" stays fast.
  async function addDoc(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setDocBusy(true); setErr('')
    const r = await uploadKycDoc(file, docType)
    setDocBusy(false)
    if (r.error) return setErr(r.error)
    setF((x) => {
      const kycDocs = [...x.kycDocs.filter((d) => !(d.type === r.doc.type && d.none)), r.doc]
      const next = requiredDocs(x.category).find((t) => !kycDocs.some((d) => d.type === t))
      if (next) setDocType(next)
      return { ...x, kycDocs }
    })
  }
  const docsChange = (fn) => setF((x) => {
    const kycDocs = fn(x.kycDocs)
    setDocType(requiredDocs(x.category).find((t) => !kycDocs.some((d) => d.type === t)) || 'other')
    return { ...x, kycDocs }
  })
  const sayNo = (t) => docsChange((ds) => [...ds.filter((d) => d.type !== t || !d.none), noDoc(t)])
  const undoNo = (t) => docsChange((ds) => ds.filter((d) => !(d.type === t && d.none)))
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
    if (!f.photoUrl) return setErr('Shop photo teeyandi (name board kanipinchela)')
    if (f.lat == null) return setErr('Shop lopala nunchoni 📍 location press cheyandi')
    setErr(''); setBusy(true)
    const r = await onboardShop({ ...f, phone: f.phone.replace(/\D/g, ''), submitKyc: needDocs.length === 0 })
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
      <b>Shop photo <small className="muted">(bayati nunchi, name board kanipinchela)</small></b>
      <PhotoPicker big url={f.photoUrl} onChange={(u) => setF((x) => ({ ...x, photoUrl: u }))} label="Take shop photo" />
      <label>Shop address<textarea rows={2} value={f.address} onChange={set('address')} placeholder="Door no, street, area, landmark" required /></label>
      <button type="button" className={'btn block' + (gps === 'ok' ? '' : ' primary')} onClick={locate} disabled={gps === 'getting'}>
        {gps === 'getting' ? '📍 Getting location…' : gps === 'ok' ? '✅ Shop location saved (tap to update)' : '📍 Shop location (shop lopala nunchoni press cheyandi)'}
      </button>
      {gps && gps !== 'ok' && gps !== 'getting' && <small className="error-text">{gps}</small>}
      <label>Owner UPI ID <small className="muted">(optional · PhonePe / GPay)</small><input value={f.upi} onChange={set('upi')} placeholder="name@ybl" autoCapitalize="none" /></label>
      <b>🪪 Documents <small className="muted">(Aadhaar / PAN, shop proof{requiredDocs(f.category).length > 2 ? ', licence' : ''})</small></b>
      {uploadedDocs(f.kycDocs).map((d) => (
        <div key={docKey(d)} className="doc-row">
          <span>✅ {docLabel(d.type)}<small className="muted"> · {d.name}</small></span>
          <button type="button" className="icon-btn" onClick={() => setF((x) => ({ ...x, kycDocs: x.kycDocs.filter((y) => y !== d) }))} aria-label="Remove">🗑️</button>
        </div>
      ))}
      <DocYesNo category={f.category} docs={f.kycDocs} docType={docType} setDocType={setDocType} onNo={sayNo} onUndo={undoNo} />
      {needDocs.length > 0 && <small className="muted">Inka: {needDocs.map(docLabel).join(', ')} (ippude leda tarvata shop lo pettochu)</small>}
      <select value={docType} onChange={(e) => setDocType(e.target.value)} aria-label="Document type">
        {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <DocSourceButtons busy={docBusy} onPick={addDoc} />
      {err && <small className="error-text">{err}</small>}
      <button className="btn primary block big" disabled={busy || docBusy}>{busy ? '⏳ Creating shop…' : docBusy ? '⏳ Document upload…' : '✅ Create shop & add items'}</button>
    </form>
  )
}

function ShopDetail({ db, shop, orders, starter, back }) {
  const c = CATEGORIES.find((x) => x.id === shop.category)
  const fresh = Date.now() - shop.createdAt < EDIT_DAYS * 86400000
  const unlocked = shop.bdmEditUntil && shop.bdmEditUntil > Date.now()
  const canEdit = fresh || unlocked
  const n = db.products.filter((p) => p.shopId === shop.id).length
  const [upi, setUpi] = useState(shop.upiId || '')
  const [lic, setLic] = useState('')
  const [licSaved, setLicSaved] = useState(false)
  const rd = shopReadiness(shop, n, { licence: false })
  return (
    <>
      <button className="btn ghost sm" onClick={() => { reloadData(); back() }}>← My shops</button>
      <div className="card sales-head">
        <div className="row"><h3 style={{ margin: 0 }}>{c?.icon || shop.icon} {shop.name}</h3><StatusBadge s={shop.status} /></div>
        <small className="muted">{c?.name} · 📞 {shop.phone} · 📦 {n} items</small>
        <small className="muted">{shop.address}</small>
        {shop.status !== 'approved' && <small className="note">Mee Bazar admin approve chesaka customers ki kanipistundi.</small>}
        {shop.status === 'approved' && <small className={orders?.today ? 'muted' : 'error-text'}>🧾 Today {orders?.today || 0} orders ({orders?.todayDelivered || 0} delivered) · total {orders?.total || 0} ({orders?.delivered || 0} delivered)</small>}
      </div>
      {shop.status !== 'approved' && (
        <div className="card sales-head">
          <b>{rd.ready ? '✅ Ready for approval' : '⏳ Approval ki inka kavali'}</b>
          {rd.checks.map((k) => <small key={k.key} className={k.ok ? 'muted' : 'error-text'}>{k.ok ? '✅' : '❌'} {k.label}</small>)}
          {rd.soft.map((k) => <small key={k.key} className="muted">{k.ok ? '✅' : '➖'} {k.label}{k.ok ? '' : ' (optional)'}</small>)}
          {shop.category === 'medical' && <small className="muted">💊 Medical shop: drug licence number kinda save cheyandi — adi lekunda admin approve cheyaleru.</small>}
        </div>
      )}
      {canEdit ? (
        <>
          <div className="card form">
            <label>Owner UPI ID
              <span style={{ display: 'flex', gap: 6 }}>
                <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@ybl" autoCapitalize="none" style={{ flex: 1 }} />
                <button type="button" className="btn sm" disabled={upi.trim() === (shop.upiId || '')} onClick={() => updateShop(shop.id, { upiId: upi.trim() })}>Save</button>
              </span>
            </label>
            <b>Shop photo</b>
            <PhotoPicker big url={shop.photoUrl} onChange={(u) => updateShop(shop.id, { photoUrl: u })} label="Take shop photo" />
            <button type="button" className={'btn block' + (shop.lat ? '' : ' primary')} onClick={() => navigator.geolocation?.getCurrentPosition(
              (p) => { if (!shop.lat || confirm('Shop location ni ippudu unna chotuki marchala? (shop lopala nunchoni press cheyandi)')) updateShop(shop.id, { lat: p.coords.latitude, lng: p.coords.longitude }) },
              () => alert('Location permission ivvandi, shop lopala nunchoni malli try cheyandi'),
              { enableHighAccuracy: true, timeout: 15000 })}>{shop.lat ? '📍 Update shop location (shop lopala nunchoni)' : '📍 Save shop location (shop lopala nunchoni)'}</button>
            {shop.lat != null && <small className="muted"><a href={`https://www.google.com/maps?q=${shop.lat},${shop.lng}`} target="_blank" rel="noreferrer">Map lo chudandi</a></small>}
            {shop.category === 'medical' && (
              <label>Drug licence number
                <span style={{ display: 'flex', gap: 6 }}>
                  <input value={lic} onChange={(e) => { setLic(e.target.value); setLicSaved(false) }} placeholder={licSaved ? 'Saved ✓' : 'e.g. TS/HYD/20B/…'} style={{ flex: 1 }} />
                  <button type="button" className="btn sm" disabled={!lic.trim()} onClick={async () => { await updateShop(shop.id, { drugLicense: lic.trim() }); setLic(''); setLicSaved(true) }}>Save</button>
                </span>
                {licSaved && <small className="muted">✅ Licence saved</small>}
              </label>
            )}
          </div>
          {unlocked && !fresh && <div className="note">🔓 Admin unlock chesaru · {new Date(shop.bdmEditUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} varaku edit cheyochu</div>}
          <ShopDetailsEdit shop={shop} />
          <OwnerPassword shop={shop} />
          <SalesShopDocs shop={shop} />
          <Products db={db} shop={shop} starter={starter} noVideo />
        </>
      ) : <div className="empty">🔒 Ee shop onboard chesi {EDIT_DAYS} rojulu ayyindi. Marpulu cheyalante <b>Mee Bazar admin ni unlock cheyamani adagandi</b> (Admin → Shops → 🔓 BDM edit).</div>}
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

// Shop name, address, phone, category and owner name (BDM, while editing is allowed).
function ShopDetailsEdit({ shop }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ name: shop.name, address: shop.address || '', phone: shop.phone || '', category: shop.category, legalName: shop.legalName || '' })
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function save(e) {
    e.preventDefault()
    if (!f.name.trim() || !f.address.trim()) return setMsg('Shop peru, address kavali')
    const ph = f.phone.replace(/\D/g, '').slice(-10)
    if (ph && ph.length !== 10) return setMsg('Phone 10 digits undali')
    const c = CATEGORIES.find((x) => x.id === f.category)
    await updateShop(shop.id, { name: f.name.trim(), address: f.address.trim(), phone: ph || shop.phone, category: f.category, icon: c?.icon || shop.icon, legalName: f.legalName.trim() })
    setMsg('Saved ✓'); setTimeout(() => setMsg(''), 2500)
  }
  if (!open) return <button className="btn block" onClick={() => setOpen(true)}>✏️ Shop details marchandi (peru, address, phone, category)</button>
  return (
    <form className="card form" onSubmit={save}>
      <div className="row"><b>✏️ Shop details</b><button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>✕</button></div>
      <label>Shop name<input value={f.name} onChange={set('name')} required /></label>
      <label>Category<select value={f.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select></label>
      <label>Shop address<textarea rows={2} value={f.address} onChange={set('address')} required /></label>
      <label>Shop phone<input value={f.phone} onChange={set('phone')} inputMode="numeric" maxLength={10} /></label>
      <label>Owner name (as on ID)<input value={f.legalName} onChange={set('legalName')} /></label>
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <button className="btn primary block">Save</button>
    </form>
  )
}

// Owner forgot the password: the BDM sets a new one with the owner (owner types it).
function OwnerPassword({ shop }) {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function save(e) {
    e.preventDefault()
    setBusy(true); setMsg('')
    const err = await salesResetOwnerPassword(shop.id, pw)
    setBusy(false)
    if (err) return setMsg(err)
    setPw(''); setMsg('✅ Owner kotha password set ayyindi. Owner ippudu /partner lo ee password tho login avvochu.')
  }
  if (!open) return <button className="btn block" onClick={() => setOpen(true)}>🔑 Owner password reset</button>
  return (
    <form className="card form" onSubmit={save}>
      <div className="row"><b>🔑 Owner kotha password</b><button type="button" className="btn ghost sm" onClick={() => { setOpen(false); setMsg('') }}>✕</button></div>
      <small className="muted">Owner ni type cheyamanandi — password owner ki matrame telisi undali.</small>
      <label>New password (min 6)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={6} required autoComplete="new-password" /></label>
      {msg && <small className={msg.startsWith('✅') ? 'muted' : 'error-text'}>{msg}</small>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
    </form>
  )
}
