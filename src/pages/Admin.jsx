import UpiQr from './UpiQr'
import { Fragment, useState, useEffect } from 'react'
import { useStore, CATEGORIES, updateShop, updateUser, updateSettings, setOrderStatus, money, timeAgo, STATUS_LABEL, adminSetPassword, setPartnerApproved, setBdmEdit, fetchAllTickets, replyTicket, ticketCode, askAgent, fetchPayouts, setPayoutAccount, setRouteEnabled, settleAllPayouts, setShowDemoShops, markFeesReceived, FEE_STATUS_LABEL, riderPayState, adminMarkRiderPaid, upiPayLink } from '../store'
import { DocLink, docLabel, requiredDocs, licenceFor, PrivatePhoto, riderMissing } from './ShopProfile'
import { shopReadiness } from '../shopReady'
import { StatusBadge, BottomNav, Stat, useShowMore, ShowMore } from './ui'
import Crm from './Crm'
import AdminPartners from './AdminPartners'
import AdminCatalog from './AdminCatalog'
import AdminSales from './AdminSales'
import AdminWallet, { useWallet } from './Wallet'
import { PeriodChips, inPeriod, summarize, paymentText, METHOD, fmtDate } from './reports'
import { AppLinksCard } from '../install'
import { logoutOtherPhones, otherPhonesCount } from '../store'
import { ChangePassword } from './Customer'

export default function Admin() {
  const { db } = useStore()
  const [tab, setTab] = useState('dashboard')
  useEffect(() => { window.scrollTo(0, 0) }, [tab])
  const pending = db.shops.filter((s) => s.status === 'pending').length
  return (
    <>
      <main className="page wide">
        {tab === 'dashboard' && <Dashboard db={db} goShops={() => setTab('shops')} />}
        {tab === 'shops' && <Shops db={db} />}
        {tab === 'orders' && <AllOrders db={db} />}
        {tab === 'users' && <Users db={db} />}
        {tab === 'riders' && <Riders db={db} />}
        {tab === 'help' && <HelpDesk db={db} />}
        {tab === 'settings' && <Settings db={db} />}
        {tab === 'agent' && <Agent />}
        {tab === 'payouts' && <Payouts db={db} />}
        {tab === 'fees' && <DeliveryFees db={db} />}
        {tab === 'riderpay' && <RiderPayouts db={db} />}
        {tab === 'business' && <Business db={db} />}
        {tab === 'wallet' && <AdminWallet db={db} />}
        {tab === 'crm' && <Crm db={db} />}
        {tab === 'partners' && <AdminPartners db={db} />}
        {tab === 'catalog' && <AdminCatalog />}
        {tab === 'sales' && <AdminSales db={db} />}
      </main>
      <BottomNav tab={tab} setTab={setTab} items={[
        ['agent', '🤖', 'Agent'], ['dashboard', '📊', 'Dashboard'], ['business', '📈', 'Business'], ['wallet', '👛', 'Wallet'], ['crm', '🤝', 'CRM'], ['partners', '🗺️', 'Partners'], ['shops', '🏪', `Shops${pending ? ` (${pending})` : ''}`], ['catalog', '📚', 'Catalog'], ['sales', '🧑‍💼', 'BDM team'], ['orders', '🧾', 'Orders'], ['users', '👥', 'Users'], ['riders', '🛵', `Riders${db.partners.filter((p) => !p.approved).length ? ` (${db.partners.filter((p) => !p.approved).length})` : ''}`], ['help', '💬', 'Help'], ['fees', '🏦', 'Delivery fees'], ['riderpay', '🛵', 'Rider pay'], ['payouts', '💸', 'Payouts'], ['settings', '⚙️', 'Settings'],
      ]} />
    </>
  )
}

function Dashboard({ db, goShops }) {
  const delivered = db.orders.filter((o) => o.status === 'delivered')
  const gmv = delivered.reduce((s, o) => s + o.total, 0)
  const { commissionOf } = useWallet(db)
  const commission = delivered.reduce((s, o) => s + commissionOf(o).commission, 0)
  const pending = db.shops.filter((s) => s.status === 'pending')
  return (
    <>
      <h2 className="page-title">Admin Dashboard</h2>
      <div className="stats">
        <Stat icon="🏪" label="Active Shops" value={db.shops.filter((s) => s.status === 'approved').length} />
        <Stat icon="🧑" label="Customers" value={db.users.filter((u) => u.role === 'customer').length} />
        <Stat icon="🧾" label="Total Orders" value={db.orders.length} />
        <Stat icon="⏳" label="Live Orders" value={db.orders.filter((o) => !['delivered', 'cancelled', 'rejected'].includes(o.status)).length} tone="orange" />
        <Stat icon="💰" label="Total Sales (GMV)" value={money(gmv)} tone="green" />
        <Stat icon="🏦" label="Commission" value={money(commission)} tone="green" />
      </div>
      {pending.length > 0 && (
        <button className="card warn-card" onClick={goShops}>⏳ <b>{pending.length} shop{pending.length > 1 ? 's' : ''}</b> waiting for approval → Review</button>
      )}
      <h3 className="section-title">Shops by category</h3>
      <div className="card">
        {CATEGORIES.map((c) => {
          const n = db.shops.filter((s) => s.category === c.id && s.status === 'approved').length
          const orders = db.orders.filter((o) => db.shops.find((s) => s.id === o.shopId)?.category === c.id).length
          return <div key={c.id} className="row"><span>{c.icon} {c.name}</span><small>{n} shops · {orders} orders</small></div>
        })}
      </div>
    </>
  )
}

const CHECKS = [
  ['photo', 'Shop photo is real and shows the name board'],
  ['details', 'Department, address & description are correct'],
  ['docs', 'Documents checked (ID, shop proof, licence)'],
  ['phone', 'Called the owner — phone number verified'],
]

function ShopReview({ s, owner, items, salesman, onClose }) {
  const [note, setNote] = useState(s.kycNote || '')
  const done = (k) => (k === 'phone' ? s.phoneVerified && s.checklist.phone : !!s.checklist[k])
  const allDone = CHECKS.every(([k]) => done(k))
  const cat = CATEGORIES.find((c) => c.id === s.category)
  const lic = licenceFor(s.category)
  const needLicence = s.category === 'medical' && !s.isSample && !String(s.drugLicense || '').trim()
  const missingDocs = requiredDocs(s.category).filter((t) => !s.kycDocs.some((d) => d.type === t))
  const rd = shopReadiness(s, items)
  function toggle(k, v) {
    const checklist = { ...s.checklist, [k]: v }
    updateShop(s.id, k === 'phone' ? { checklist, phoneVerified: v } : { checklist })
  }
  return (
    <div className="review card">
      <div className="row"><h3>{s.icon} {s.name}</h3><button className="btn ghost sm" onClick={onClose}>✕ Close</button></div>
      <div className="review-grid">
        <div>
          {s.photoUrl ? <a href={s.photoUrl} target="_blank" rel="noreferrer"><img className="review-photo" src={s.photoUrl} alt="Shop" /></a>
            : <div className="review-photo empty">No shop photo yet</div>}
        </div>
        <div className="review-info">
          <p><b>Department:</b> {cat?.icon} {cat?.name}</p>
          <p><b>Address:</b> {s.address || '—'}</p>
          <p><b>About:</b> {s.description || <i className="muted">No description</i>}</p>
          <p><b>Owner:</b> {s.legalName || owner?.name || '—'} · <a href={`tel:${s.phone || owner?.phone}`}>📞 {s.phone || owner?.phone}</a>
            {' '}<a href={`https://wa.me/91${String(s.phone || owner?.phone || '').replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer">WhatsApp</a></p>
          <p><b>{lic.label.replace(' (optional)', '')}:</b> {s[lic.key] || '—'} · <b>GST:</b> {s.gst || '—'}</p>
          <p><b>Documents:</b> {s.kycDocs.length ? s.kycDocs.map((d) => <Fragment key={d.path || `none-${d.type}`}><DocLink doc={d} />{' '}</Fragment>) : <i className="muted">none uploaded</i>}</p>
          {missingDocs.length > 0 && <small className="error-text">Missing: {missingDocs.map(docLabel).join(', ')}</small>}
          {needLicence && <small className="error-text">Medical shop: the drug licence number is required before approval.</small>}
          <p><b>KYC:</b> {s.kycStatus.replace('_', ' ')}</p>
          {salesman && <p><b>Added by BDM:</b> {salesman.name} · {salesman.phone}</p>}
        </div>
      </div>
      <h4>{rd.ready ? '✅ Shop is ready' : '⚠️ Shop not ready yet'}</h4>
      <div className="job-meta">
        {[...rd.checks, ...rd.soft].map((c) => <span key={c.key} className={c.ok || rd.soft.includes(c) ? '' : 'error-text'}>{c.ok ? '✅' : rd.soft.includes(c) ? '➖' : '❌'} {c.label}</span>)}
      </div>
      {s.lat != null && <small><a href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noreferrer">📍 Open location on Google Maps</a></small>}
      <UpiQr shopName={s.name} upiId={s.upiId || ''} upiQr={s.upiQr} onSave={(v) => updateShop(s.id, v)} />
      <h4>Approval checklist</h4>
      {CHECKS.map(([k, label]) => (
        <label key={k} className="check-row">
          <input type="checkbox" checked={done(k)} onChange={(e) => toggle(k, e.target.checked)} /> {label}
        </label>
      ))}
      <label>Note to owner (shown if you send back)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Shop photo is blurry, please upload again" /></label>
      <div className="actions">
        <button className="btn ghost" onClick={() => { if (!note.trim()) return alert('Write a note so the owner knows what to fix'); updateShop(s.id, { kycStatus: 'rejected', kycNote: note.trim() }) }}>Send back to owner</button>
        <button className="btn primary" disabled={!allDone || needLicence} title={needLicence ? 'Add the drug licence number first' : allDone ? '' : 'Tick all checks first'}
          onClick={() => { if (!rd.ready && !confirm(`${s.name} is missing: ${rd.missing.map((c) => c.label).join(', ')}. Customers may see an incomplete shop. Approve anyway?`)) return; updateShop(s.id, { status: 'approved', kycStatus: 'verified', kycNote: '' }); onClose() }}>
          {needLicence ? 'Drug licence number needed' : allDone ? '✅ Approve shop' : `Approve (${CHECKS.filter(([k]) => done(k)).length}/${CHECKS.length} checks)`}
        </button>
      </div>
    </div>
  )
}

function Shops({ db }) {
  const [reviewId, setReviewId] = useState(null)
  const [filter, setFilter] = useState('all')
  const list = db.shops.filter((s) => filter === 'all' || s.status === filter)
  const itemsOf = new Map()
  for (const p of db.products) itemsOf.set(p.shopId, (itemsOf.get(p.shopId) || 0) + 1)
  const userOf = (id) => id && db.users.find((u) => u.id === id)
  return (
    <>
      <h2 className="page-title">Shops</h2>
      <div className="chips">
        {['all', 'pending', 'approved', 'blocked'].map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)} ({f === 'all' ? db.shops.length : db.shops.filter((s) => s.status === f).length})
          </button>
        ))}
      </div>
      {reviewId && db.shops.find((x) => x.id === reviewId) && (() => {
        const rs = db.shops.find((x) => x.id === reviewId)
        return <ShopReview s={rs} owner={db.users.find((u) => u.id === rs.ownerId)} items={itemsOf.get(rs.id) || 0} salesman={userOf(rs.onboardedBy)} onClose={() => setReviewId(null)} />
      })()}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Shop</th><th>Category</th><th>Owner</th><th>Orders</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {list.map((s) => {
              const owner = db.users.find((u) => u.id === s.ownerId)
              const c = CATEGORIES.find((x) => x.id === s.category)
              return (
                <tr key={s.id}>
                  <td><b>{s.icon} {s.name}</b>{s.isSample && <small className="badge">demo</small>}<br /><small className="muted">{s.address}</small>
                    {s.status === 'pending' && <><br /><small className="muted">KYC: {s.kycStatus.replace('_', ' ')} · {CHECKS.filter(([k]) => (k === 'phone' ? s.phoneVerified && s.checklist.phone : s.checklist[k])).length}/{CHECKS.length} checks</small>
                    {(() => { const rd = shopReadiness(s, itemsOf.get(s.id) || 0); return <><br /><small className={rd.ready ? 'muted' : 'error-text'}>{rd.ready ? '✅ Ready' : `⚠️ Missing: ${rd.missing.map((c) => c.label).join(', ')}`}</small></> })()}
                    {userOf(s.onboardedBy) && <><br /><small className="muted">🧑‍💼 by {userOf(s.onboardedBy).name}</small></>}</>}</td>
                  <td>{c?.icon} {c?.name}</td>
                  <td>{owner?.name}<br /><small className="muted">{owner?.phone}</small></td>
                  <td>{db.orders.filter((o) => o.shopId === s.id).length}</td>
                  <td><span className={'badge sh-' + s.status}>{s.status}</span>{s.status === 'approved' && !s.open && <small className="muted"> (closed)</small>}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => { setReviewId(s.id); window.scrollTo(0, 0) }}>{s.status === 'pending' ? '🔍 Review' : 'View'}</button>
                    {s.status !== 'blocked' && <button className="btn danger sm" onClick={() => confirm(`Block ${s.name}?`) && updateShop(s.id, { status: 'blocked' })}>Block</button>}
                    {s.onboardedBy && (s.bdmEditUntil && s.bdmEditUntil > Date.now()
                      ? <button className="btn ghost sm" title={'BDM can edit till ' + new Date(s.bdmEditUntil).toLocaleDateString('en-IN')} onClick={() => setBdmEdit(s.id, 0)}>🔒 Lock BDM</button>
                      : <button className="btn ghost sm" title="Let the BDM edit this shop again for 7 days" onClick={() => confirm(`Let ${userOf(s.onboardedBy)?.name || 'the BDM'} edit ${s.name} for 7 days (details, location, items, owner password)?`) && setBdmEdit(s.id, 7)}>🔓 BDM edit</button>)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function AllOrders({ db }) {
  const [status, setStatus] = useState('all')
  const list = db.orders.filter((o) => status === 'all' || o.status === status)
  return (
    <>
      <h2 className="page-title">All Orders</h2>
      <select className="filter" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="all">All statuses</option>
        {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Order</th><th>Shop</th><th>Customer</th><th>Amount</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.map((o) => {
              const shop = db.shops.find((s) => s.id === o.shopId)
              const cust = db.users.find((u) => u.id === o.customerId)
              return (
                <tr key={o.id}>
                  <td><b>#{o.code}</b><br /><small className="muted">{timeAgo(o.createdAt)}</small></td>
                  <td>{shop?.icon} {shop?.name}</td>
                  <td>{cust?.name}<br /><small className="muted">{cust?.phone}</small></td>
                  <td>{money(o.total)}<br /><small className="muted">{o.payment}</small></td>
                  <td><StatusBadge s={o.status} /></td>
                  <td>{!['delivered', 'cancelled', 'rejected'].includes(o.status) &&
                    <button className="btn ghost sm" onClick={() => confirm('Cancel this order?') && setOrderStatus(o.id, 'cancelled')}>Cancel</button>}</td>
                </tr>
              )
            })}
            {list.length === 0 && <tr><td colSpan={6} className="muted">No orders</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

// "Forgot password": the user contacts support, admin sets a temporary password
// here and tells it to them; they can change it later in Profile.
async function resetPassword(u) {
  const temp = String(Math.floor(100000 + Math.random() * 900000))
  const pw = prompt(`New password for ${u.name} (${u.phone}).\nAt least 6 characters. Tell this to the user on call/WhatsApp:`, temp)
  if (pw == null) return
  const r = await adminSetPassword(u.id, pw.trim())
  if (r.error) return alert(r.error)
  alert(`Done ✓\n${u.name} can now login with:\nMobile: ${u.phone}\nPassword: ${pw.trim()}\n\nAsk them to change it in Profile → Change password.`)
}

function Riders({ db }) {
  const list = [...db.partners].sort((a, b) => (a.approved - b.approved) || (b.online - a.online))
  const active = (id) => db.orders.filter((o) => o.partnerId === id && !['delivered', 'cancelled', 'rejected'].includes(o.status)).length
  const done = (id) => db.orders.filter((o) => o.partnerId === id && o.status === 'delivered').length
  return (
    <>
      <h2 className="page-title">Delivery partners</h2>
      <div className="stats">
        <Stat icon="🛵" label="Riders" value={db.partners.length} />
        <Stat icon="🟢" label="Online now" value={db.partners.filter((p) => p.online && p.approved).length} tone="green" />
        <Stat icon="⏳" label="Waiting approval" value={db.partners.filter((p) => !p.approved).length} />
      </div>
      {list.length === 0 && <div className="empty">No riders yet. Share www.meebazar.shop/delivery with delivery boys to join.</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Selfie</th><th>Rider</th><th>Vehicle & documents</th><th>Status</th><th>Deliveries</th><th>Action</th></tr></thead>
          <tbody>
            {list.map((p) => {
              const u = db.users.find((x) => x.id === p.id)
              const miss = riderMissing(p)
              return (
                <tr key={p.id}>
                  <td><PrivatePhoto path={p.selfie} alt={u?.name || 'Rider'} className="rider-selfie sm" /></td>
                  <td><b>{u?.name || 'Rider'}</b><br /><a href={`tel:${u?.phone}`}>📞 {u?.phone}</a><br /><small className="muted">joined {timeAgo(p.createdAt)}</small></td>
                  <td>{p.vehicleType}<br /><small>{p.vehicleNumber}</small>{p.license && <><br /><small className="muted">DL {p.license}</small></>}
                    {(p.kycDocs || []).map((d) => <div key={d.path || `none-${d.type}`}><DocLink doc={d} /></div>)}
                    {miss.length > 0 && <div><small className="error-text">Missing: {miss.map(docLabel).join(', ')}</small></div>}</td>
                  <td>{!p.approved ? <span className="badge sh-pending">Pending</span> : p.online ? <span className="badge sh-approved">Online</span> : <span className="badge">Offline</span>}
                    {p.lastSeen && <><br /><small className="muted">seen {timeAgo(p.lastSeen)}</small></>}</td>
                  <td>{done(p.id)} done{active(p.id) ? ` · ${active(p.id)} active` : ''}</td>
                  <td>{p.approved
                    ? <button className="btn danger sm" onClick={() => { if (confirm('Block this rider? They will stop getting orders.')) setPartnerApproved(p.id, false) }}>Block</button>
                    : miss.length
                      ? <small className="muted">Selfie / documents kosam wait</small>
                      : <button className="btn primary sm" onClick={() => { if (confirm(`Approve ${u?.name}? Selfie, licence and ID check chesara? Call chesi confirm cheyandi.`)) setPartnerApproved(p.id, true) }}>Approve</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Users({ db }) {
  const [role, setRole] = useState('customer')
  const list = db.users.filter((u) => u.role === role)
  return (
    <>
      <h2 className="page-title">Users</h2>
      <div className="chips">
        {[['customer', 'Customers'], ['owner', 'Shop Owners'], ['admin', 'Admins']].map(([r, l]) => (
          <button key={r} className={role === r ? 'active' : ''} onClick={() => setRole(r)}>{l} ({db.users.filter((u) => u.role === r).length})</button>
        ))}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Phone</th><th>{role === 'owner' ? 'Shop' : 'Orders'}</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td><b>{u.name}</b>{u.address && <><br /><small className="muted">{u.address}</small></>}</td>
                <td>{u.phone}</td>
                <td>{role === 'owner' ? db.shops.find((s) => s.id === u.shopId)?.name : db.orders.filter((o) => o.customerId === u.id).length}</td>
                <td><span className={'badge ' + (u.active ? 'sh-approved' : 'sh-blocked')}>{u.active ? 'active' : 'blocked'}</span></td>
                <td>{u.role !== 'admin' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className={'btn sm ' + (u.active ? 'danger' : 'primary')} onClick={() => updateUser(u.id, { active: !u.active })}>
                      {u.active ? 'Block' : 'Unblock'}
                    </button>
                    <button className="btn sm" onClick={() => resetPassword(u)}>🔑 Reset password</button>
                  </div>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Settings({ db }) {
  const [f, setF] = useState(db.settings)
  const [saved, setSaved] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: Number(e.target.value) })
  const upiOk = !f.companyUpiId || /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(String(f.companyUpiId).trim())
  return (
    <>
      <h2 className="page-title">Platform Settings</h2>
      <div className="card form">
        <div className="grid2">
          <label>Delivery fee ₹<input type="number" value={f.deliveryFee} onChange={set('deliveryFee')} /></label>
          <label>Delivery fee covers first … km<input type="number" step="0.5" value={f.deliveryBaseKm} onChange={set('deliveryBaseKm')} /></label>
          <label>Customer ₹ per extra km<input type="number" value={f.deliveryPerKm} onChange={set('deliveryPerKm')} /></label>
          <label>Free delivery above ₹<input type="number" value={f.freeDeliveryAbove} onChange={set('freeDeliveryAbove')} /></label>
          <label>Common commission % <small className="muted">(one shop: 👛 Wallet)</small><input type="number" value={f.commission} onChange={set('commission')} /></label>
          <label>Rider base pay ₹ (first km)<input type="number" value={f.riderPayMin} onChange={set('riderPayMin')} /></label>
          <label>Base covers first … km<input type="number" step="0.5" value={f.riderBaseKm} onChange={set('riderBaseKm')} /></label>
          <label>Rider ₹ per extra km<input type="number" value={f.riderPayPerKm} onChange={set('riderPayPerKm')} /></label>
          <label>Rider pay hold (days)<input type="number" value={f.riderHoldDays} onChange={set('riderHoldDays')} /></label>
          <label>Max delivery distance km (0 = no limit)<input type="number" value={f.maxDeliveryKm} onChange={set('maxDeliveryKm')} /></label>
        </div>
        <small className="muted">Rider pay = base ₹{f.riderPayMin} for the first {f.riderBaseKm} km + ₹{f.riderPayPerKm} per extra km (shop → customer, straight line). e.g. 1 km → ₹{f.riderPayMin}, 5 km → ₹{Math.round(f.riderPayMin + Math.max(5 - f.riderBaseKm, 0) * f.riderPayPerKm)}. Customer pays ₹{f.deliveryFee} for the first {f.deliveryBaseKm} km + ₹{f.deliveryPerKm} per extra km; free delivery above ₹{f.freeDeliveryAbove} only within {f.deliveryBaseKm} km. New orders use the new rates.</small>
        <label>Mee Bazar UPI ID (delivery fees come here)
          <input value={f.companyUpiId || ''} onChange={(e) => setF({ ...f, companyUpiId: e.target.value })} placeholder="e.g. meebazar@ybl" />
        </label>
        <small className="muted">Customers paying by UPI pay items to the shop and the delivery fee to this UPI ID. For cash orders, the rider shows this UPI QR at the door. Empty = old flow (whole amount to the shop).</small>
        {!upiOk && <small className="error-text">UPI ID looks like name@bank</small>}
        <button className="btn primary" disabled={!upiOk} onClick={() => { updateSettings(f); setSaved(true); setTimeout(() => setSaved(false), 1500) }}>{saved ? 'Saved ✓' : 'Save'}</button>
      </div>
      <DemoShopsSwitch db={db} />
      <AdminPhones />
      <ChangePassword />
      <AppLinksCard />
    </>
  )
}

// The admin login may be open on several phones; no limit. From here the others can be logged out.
function AdminPhones() {
  const [n, setN] = useState(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { otherPhonesCount().then(setN) }, [])
  async function out() {
    if (!confirm('Log out this admin account on every other phone?')) return
    const r = await logoutOtherPhones()
    setMsg(r.error || `✓ ${r.count} phone${r.count === 1 ? '' : 's'} logged out`)
    if (!r.error) setN(0)
  }
  return (
    <div className="card form">
      <b>📱 Phones using this admin login</b>
      <small className="muted">{n == null ? 'Checking…' : `This phone${n ? ` + ${n} more` : ' only'}.`} Logout on one phone does not log out the others.</small>
      <small className="muted">To stop someone's access: change the password below, then log out the other phones here.</small>
      {n > 0 && <button className="btn ghost block" onClick={out}>Log out the other phones</button>}
      {msg && <small className={msg.startsWith('✓') ? 'muted' : 'error-text'}>{msg}</small>}
    </div>
  )
}

// Demo (sample) shops are for testing; real customers should not order from them.
function DemoShopsSwitch({ db }) {
  const [busy, setBusy] = useState(false)
  const on = !!db.settings.showDemoShops
  const demo = db.shops.filter((s) => s.isSample).length
  const real = db.shops.filter((s) => !s.isSample && s.status === 'approved').length
  async function toggle() {
    setBusy(true)
    const r = await setShowDemoShops(!on)
    setBusy(false)
    if (r.error) alert(r.error)
  }
  return (
    <div className="card">
      <div className="row">
        <div>
          <b>Demo shops for customers: {on ? 'SHOWN' : 'HIDDEN'}</b><br />
          <small className="muted">{demo} demo shops · {real} real approved shops. When hidden, customers only see real shops. Admin still sees everything.</small>
        </div>
        <button className={'btn ' + (on ? 'primary' : 'ghost')} disabled={busy} onClick={toggle}>{on ? 'Hide demo shops' : 'Show demo shops'}</button>
      </div>
    </div>
  )
}

// Help desk: requests from the in-app help chat (customers and riders).
function HelpDesk({ db }) {
  const [list, setList] = useState(null)
  const [show, setShow] = useState('open')
  const [draft, setDraft] = useState({})
  const load = () => fetchAllTickets().then(setList)
  useEffect(() => { load() }, [])
  async function save(tk, status) {
    const err = await replyTicket(tk.id, { reply: draft[tk.id] ?? tk.admin_reply ?? '', status })
    if (err) return alert(err)
    load()
  }
  const rows = (list || []).filter((tk) => show === 'all' || (show === 'open' ? tk.status !== 'resolved' : tk.status === 'resolved'))
  return (
    <>
      <div className="row"><h2 className="page-title">Help requests</h2><button className="btn sm" onClick={load}>↻ Refresh</button></div>
      <div className="chips">
        {[['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']].map(([k, l]) => <button key={k} className={show === k ? 'active' : ''} onClick={() => setShow(k)}>{l}</button>)}
      </div>
      {list === null && <div className="empty">Loading…</div>}
      {list && !rows.length && <div className="empty">No requests here 🎉</div>}
      {rows.map((tk) => {
        const u = db.users.find((x) => x.id === tk.user_id)
        const o = tk.order_id ? db.orders.find((x) => x.id === tk.order_id) : null
        return (
          <div key={tk.id} className="card">
            <div className="row"><b>{tk.subject}</b><small className={'tk-' + tk.status}>{tk.status.replace('_', ' ')}</small></div>
            <small className="muted">#{ticketCode(tk.id)} · {timeAgo(Date.parse(tk.created_at))} · {u ? `${u.name} (${u.role}) · ${u.phone}` : 'User'}{o ? ` · Order #${o.code} · ${money(o.total)}` : ''}</small>
            <p style={{ whiteSpace: 'pre-line' }}>{tk.body}</p>
            <label>Reply (customer sees this in the app)
              <textarea rows={2} value={draft[tk.id] ?? tk.admin_reply ?? ''} onChange={(e) => setDraft({ ...draft, [tk.id]: e.target.value })} placeholder="e.g. Sorry! Refund of ₹40 started, reaches in 5–7 days." />
            </label>
            <div className="actions">
              <button className="btn sm" onClick={() => save(tk, 'in_progress')}>Reply · keep open</button>
              <button className="btn primary sm" onClick={() => save(tk, 'resolved')}>Reply &amp; resolve</button>
            </div>
          </div>
        )
      })}
    </>
  )
}

// ---------------------------------------------------------------- AI agent
const AGENT_KEY = 'meebazar-agent-chat'
const AGENT_IDEAS = [
  'ఈ రోజు ఎన్ని orders వచ్చాయి? ఏమైనా stuck అయ్యాయా?',
  'Approval కోసం wait చేస్తున్న shops చూపించు',
  'Mahesh kirana owner products upload cheyyalekapotunnadu, enduku?',
  'Open help requests కి reply draft చెయ్యి',
]
const TOOL_LABEL = {
  set_shop_status: 'Shop status', update_shop: 'Shop settings', update_product: 'Product', change_shop_prices: 'Prices (bulk)',
  add_products: 'Add products', set_order_status: 'Order status', set_rider_approval: 'Rider approval', set_user_active: 'User block/unblock',
  reply_ticket: 'Help reply', update_settings: 'Platform settings', send_payouts: '💸 Send payouts', link_payout_account: 'Payout account',
}

// Text the admin should see from one message (skips thinking and tool plumbing).
function agentText(m) {
  if (typeof m.content === 'string') return m.content
  return (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
}

function Agent() {
  const [messages, setMessages] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(AGENT_KEY)) || [] } catch { return [] }
  })
  // Changes waiting for Approve/Cancel = write tool calls in the last agent turn.
  // Worked out from the chat itself, so it survives a page reload or a failed request.
  const last = messages[messages.length - 1]
  const pending = last?.role === 'assistant' && Array.isArray(last.content)
    ? last.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }))
    : []
  const waiting = pending.length > 0
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { try { sessionStorage.setItem(AGENT_KEY, JSON.stringify(messages)) } catch { /* storage full or blocked */ } }, [messages])

  async function run(next, decision) {
    setBusy(true); setErr('')
    const out = await askAgent(next, decision)
    setBusy(false)
    if (out.error) { setErr(out.error); return }
    setMessages(out.messages)
  }
  function send(text) {
    const t = (text ?? input).trim()
    if (!t || busy || waiting) return
    setInput('')
    const next = [...messages, { role: 'user', content: t }]
    setMessages(next)
    run(next)
  }
  function reset() { setMessages([]); setErr('') }

  const shown = messages
    .map((m, i) => ({ i, role: m.role, text: agentText(m) }))
    .filter((m) => m.text)

  return (
    <>
      <div className="row"><h2 className="page-title">🤖 Mee Bazar Agent</h2>{messages.length > 0 && <button className="btn sm ghost" onClick={reset}>New chat</button>}</div>
      <small className="muted">Telugu / English lo adugu. Shops, products, orders, riders, help requests anni chusi pani chestundi. Data maarche pani <b>nuvvu Approve</b> chesthe ne jarugutundi.</small>
      <div className="agent-chat">
        {shown.length === 0 && (
          <div className="agent-ideas">
            {AGENT_IDEAS.map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}
          </div>
        )}
        {shown.map((m) => <div key={m.i} className={'agent-msg ' + m.role}>{m.text}</div>)}
        {busy && <div className="agent-msg assistant muted">Thinking…</div>}
        {waiting && !busy && (
          <div className="card agent-approve">
            <b>Approve these changes?</b>
            <ul>{pending.map((p) => <li key={p.id}><b>{TOOL_LABEL[p.name] || p.name}</b>: <code>{JSON.stringify(p.input)}</code></li>)}</ul>
            <div className="actions">
              <button className="btn ghost" disabled={busy} onClick={() => run(messages, 'reject')}>Cancel</button>
              <button className="btn primary" disabled={busy} onClick={() => run(messages, 'approve')}>✅ Approve</button>
            </div>
          </div>
        )}
        {err && <div className="error">{err}</div>}
      </div>
      <form className="agent-input" onSubmit={(e) => { e.preventDefault(); send() }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={waiting ? 'Approve or cancel first' : 'Ask the agent…'} disabled={busy || waiting} />
        <button className="btn primary" disabled={busy || waiting || !input.trim()}>Send</button>
      </form>
    </>
  )
}

// ---------------------------------------------------------------- payouts (Razorpay Route)
// Online-paid orders: after delivery the server sends the shop's share
// (item total − commission) and the rider's pay to their Razorpay Linked
// Accounts. Cash (COD) orders are not touched — settle those by hand.
const PAYOUT_LABEL = { sent: '✅ Sent', processing: '⏳ Sending', failed: '❌ Failed', waiting_account: '🔗 Link account' }

function Payouts({ db }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({})
  const [note, setNote] = useState('')
  const load = () => fetchPayouts().then((r) => { if (r.error) setErr(r.error); else { setErr(''); setData(r) } })
  useEffect(() => { load() }, [])

  if (err) return <><h2 className="page-title">💸 Payouts</h2><div className="error">{err}</div></>
  if (!data) return <div className="empty">Loading…</div>

  const accOf = (type, id, field = 'account_id') => data.accounts.find((a) => a.party_type === type && a.party_id === id)?.[field] || ''
  const shops = db.shops.filter((s) => !s.isSample && s.status === 'approved')
  const riders = db.partners.filter((p) => p.approved)
  const nameOf = (type, id) => type === 'shop' ? (db.shops.find((s) => s.id === id)?.name || 'Shop') : (db.users.find((u) => u.id === id)?.name || 'Rider')
  const codeOf = (id) => db.orders.find((o) => o.id === id)?.code || '—'
  const sum = (st) => data.payouts.filter((p) => p.status === st).reduce((t, p) => t + Number(p.amount), 0)

  async function toggle() {
    const on = !data.enabled
    if (on && !confirm('Turn ON automatic payouts?\n\nFrom now on, every delivered online order sends the shop share and rider pay from that payment to their Razorpay accounts. Money sent cannot be pulled back from here.')) return
    const r = await setRouteEnabled(on)
    if (r.error) return alert(r.error)
    load()
  }
  async function saveAcc(type, id, field) {
    const key = field + type + id
    const r = await setPayoutAccount(type, id, draft[key] ?? accOf(type, id, field), field)
    if (r.error) return alert(r.error)
    setDraft({ ...draft, [key]: undefined }); load()
  }
  async function payNow() {
    setBusy(true); setNote('')
    const r = await settleAllPayouts()
    setBusy(false)
    if (r.error) return setNote('❌ ' + r.error)
    const n = (r.results || []).filter((x) => x.results).length
    setNote(r.results?.[0]?.skipped ? 'ℹ️ ' + r.results[0].skipped : `Checked ${n} order${n === 1 ? '' : 's'}.`)
    load()
  }
  // Plain function (not a component) so the input keeps focus while typing.
  const accCell = (type, id, field, placeholder) => {
    const key = field + type + id
    const saved = accOf(type, id, field)
    const val = draft[key] ?? saved
    return (
      <td>
        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <input value={val} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
          {val !== saved ? <button className="btn primary sm" onClick={() => saveAcc(type, id, field)}>Save</button> : saved ? <span title="Linked">🔗</span> : null}
        </div>
      </td>
    )
  }
  const accRow = ({ type, id, name, sub }) => (
    <tr key={type + id}>
      <td><b>{name}</b>{sub && <><br /><small className="muted">{sub}</small></>}</td>
      {accCell(type, id, 'account_id', 'acc_XXXXXXXX')}
      {accCell(type, id, 'cashfree_vendor_id', 'vendor id')}
    </tr>
  )

  return (
    <>
      <h2 className="page-title">💸 Payouts</h2>
      <div className={'card ' + (data.enabled ? '' : 'warn-card')}>
        <div className="row">
          <div><b>Automatic payouts (Razorpay Route / Cashfree Easy Split) are {data.enabled ? 'ON' : 'OFF'}</b><br />
            <small className="muted">Online-paid orders only. After delivery: shop gets item total − its commission, rider gets the rider pay per order. Cash orders are settled by hand.</small></div>
          <button className={'btn ' + (data.enabled ? 'ghost' : 'primary')} onClick={toggle}>{data.enabled ? 'Turn off' : 'Turn on'}</button>
        </div>
      </div>
      <div className="stats">
        <Stat icon="✅" label="Sent" value={money(sum('sent'))} tone="green" />
        <Stat icon="🔗" label="Waiting for account" value={money(sum('waiting_account'))} />
        <Stat icon="❌" label="Failed" value={money(sum('failed'))} />
      </div>
      <div className="row"><button className="btn primary" disabled={busy || !data.enabled} onClick={payNow}>{busy ? 'Paying…' : 'Pay pending now'}</button>{note && <small>{note}</small>}</div>

      <h3 className="section-title">Recent payouts</h3>
      {data.payouts.length === 0 ? <div className="empty">No payouts yet</div> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>Order</th><th>To</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{data.payouts.map((p) => (
            <tr key={p.id}>
              <td>#{codeOf(p.order_id)}<br /><small className="muted">{timeAgo(Date.parse(p.created_at))}</small></td>
              <td>{p.party_type === 'shop' ? '🏪' : '🛵'} {nameOf(p.party_type, p.party_id)}</td>
              <td>{money(Number(p.amount))}</td>
              <td>{PAYOUT_LABEL[p.status] || p.status}{p.error && <><br /><small className="muted">{p.error}</small></>}{p.razorpay_transfer_id && <><br /><small className="muted">{p.razorpay_transfer_id}</small></>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}

      <h3 className="section-title">Razorpay linked accounts</h3>
      <small className="muted">Fill the column for the payment gateway you use. <b>Razorpay:</b> create each shop owner and rider in Razorpay → Route → Accounts and paste the acc_ id (transfers start 24 hours later). <b>Cashfree:</b> add them in Cashfree → Easy Split → Vendors and paste the Vendor ID. Bank details are entered at the gateway, never here.</small>
      <div className="card table-wrap"><table>
        <thead><tr><th>Shop / Rider</th><th>Razorpay Route</th><th>Cashfree Easy Split</th></tr></thead>
        <tbody>
          {shops.map((s) => accRow({ type: 'shop', id: s.id, name: '🏪 ' + s.name, sub: s.phone }))}
          {riders.map((r) => { const u = db.users.find((x) => x.id === r.id); return accRow({ type: 'rider', id: r.id, name: '🛵 ' + (u?.name || 'Rider'), sub: u?.phone }) })}
        </tbody>
      </table></div>
    </>
  )
}

// ---------------------------------------------------------------- business report
// How much business the platform does: totals, each shop's sales, who orders
// the most, and every transaction. Sales = delivered orders.
function Business({ db }) {
  const [period, setPeriod] = useState('30d')
  const [method, setMethod] = useState('all')
  const [shopF, setShopF] = useState('')
  const all = inPeriod(db.orders, period)
  const { commissionOf } = useWallet(db)
  const sum = summarize(all, commissionOf)
  const shopName = (id) => db.shops.find((s) => s.id === id)?.name || 'Shop'
  const person = (id) => db.users.find((u) => u.id === id)

  const byShop = new Map()
  for (const o of all) {
    const r = byShop.get(o.shopId) || { id: o.shopId, orders: 0, delivered: 0, sales: 0, commission: 0, charged: 0 }
    r.orders++
    if (o.status === 'delivered') { const c = commissionOf(o); r.delivered++; r.sales += o.itemTotal; r.commission += c.commission; r.charged += c.charged }
    byShop.set(o.shopId, r)
  }
  const shops = [...byShop.values()].sort((a, b) => b.sales - a.sales)

  const byCustomer = new Map()
  for (const o of all) {
    const r = byCustomer.get(o.customerId) || { id: o.customerId, orders: 0, spent: 0, last: 0 }
    r.orders++
    if (o.status === 'delivered' || o.paymentStatus === 'paid') r.spent += o.total
    r.last = Math.max(r.last, o.createdAt)
    byCustomer.set(o.customerId, r)
  }
  const customers = [...byCustomer.values()].sort((a, b) => b.spent - a.spent || b.orders - a.orders).slice(0, 15)

  const tx = all.filter((o) => (method === 'all' || (method === 'cash' ? o.payment === 'COD' : o.payment !== 'COD')) && (!shopF || o.shopId === shopF))
  const [limit, sentinel, more] = useShowMore(30, `${period}|${method}|${shopF}`)

  return (
    <>
      <h2 className="page-title">📈 Business</h2>
      <PeriodChips value={period} onChange={setPeriod} />
      <div className="stats">
        <Stat icon="💰" label="Sales (GMV)" value={money(sum.gmv)} tone="orange" />
        <Stat icon="🧾" label="Orders" value={sum.orders} />
        <Stat icon="✅" label="Delivered" value={sum.delivered} tone="green" />
        <Stat icon="🏦" label="Mee Bazar commission" value={money(sum.commission)} tone="green" />
      </div>
      <div className="card bill">
        <div><span>Items sold (delivered)</span><span>{money(sum.itemSales)}</span></div>
        <div><span>Delivery fees collected</span><span>{money(sum.deliveryFees)}</span></div>
        <div><span>Promo discounts given</span><span>− {money(sum.discounts)}</span></div>
        <div><span>Paid online / UPI</span><span>{money(sum.online)}</span></div>
        <div><span>Paid in cash</span><span>{money(sum.cash)}</span></div>
        <div><span>Average order</span><span>{money(sum.avg)}</span></div>
        <div><span>Cancelled / rejected orders</span><span>{sum.cancelled}</span></div>
        <div><span>Mee Bazar commission (worked out)</span><span>{money(sum.commission)}</span></div>
        <div><span>Commission really taken from shops</span><span>{money(sum.charged)}</span></div>
        <div className="total"><span>Shops' share (after commission)</span><span>{money(sum.shopShare)}</span></div>
      </div>

      <h3 className="section-title">Sales by shop</h3>
      {shops.length === 0 ? <div className="empty">No orders in this period</div> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>Shop</th><th>Orders</th><th>Sales</th><th>Commission</th><th>Shop gets</th></tr></thead>
          <tbody>{shops.map((r) => {
            return (
              <tr key={r.id} className="tap" onClick={() => setShopF(shopF === r.id ? '' : r.id)}>
                <td><b>{shopName(r.id)}</b>{shopF === r.id && <small className="muted"> · filtered</small>}</td>
                <td>{r.delivered}/{r.orders}</td><td>{money(r.sales)}</td><td>{money(r.commission)}</td><td>{money(r.sales - r.charged)}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}

      <h3 className="section-title">Top customers</h3>
      {customers.length === 0 ? <div className="empty">No customers in this period</div> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Last order</th></tr></thead>
          <tbody>{customers.map((r) => {
            const u = person(r.id)
            return <tr key={r.id}><td><b>{u?.name || 'Customer'}</b><br /><small className="muted">{u?.phone}</small></td><td>{r.orders}</td><td>{money(r.spent)}</td><td><small>{timeAgo(r.last)}</small></td></tr>
          })}</tbody>
        </table></div>
      )}

      <h3 className="section-title">Transactions <small>· {tx.length}</small></h3>
      <div className="chips">
        {[['all', 'All'], ['online', 'Online / UPI'], ['cash', 'Cash']].map(([k, l]) => <button key={k} className={method === k ? 'active' : ''} onClick={() => setMethod(k)}>{l}</button>)}
        {shopF && <button className="active" onClick={() => setShopF('')}>{shopName(shopF)} ✕</button>}
      </div>
      {tx.length === 0 && <div className="empty">No transactions</div>}
      <div className="card tx-list">
        {tx.slice(0, limit).map((o) => (
          <div key={o.id} className="tx-row">
            <span className="tx-main">
              <b>#{o.code} · {shopName(o.shopId)}</b>
              <small className="muted">{fmtDate(o.createdAt)} · {person(o.customerId)?.name || 'Customer'} · {METHOD[o.payment] || o.payment} · {paymentText(o)}</small>
            </span>
            <span className="tx-amt"><b>{money(o.total)}</b><small><StatusBadge s={o.status} /></small></span>
          </div>
        ))}
      </div>
      <ShowMore shown={Math.min(limit, tx.length)} total={tx.length} sentinel={sentinel} more={more} />
    </>
  )
}

// Delivery fees belong to Mee Bazar. Online (Razorpay) fees are already in the
// Mee Bazar account; UPI fees need a bank check; cash fees are with riders
// until they pay Mee Bazar. Admin ticks them off as received.
function DeliveryFees({ db }) {
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('check')
  const withFee = db.orders.filter((o) => o.deliveryFee > 0 && o.feeStatus && o.feeStatus !== 'none' && !['cancelled', 'rejected'].includes(o.status))
  const sum = (list) => list.reduce((t, o) => t + o.deliveryFee, 0)
  const upi = withFee.filter((o) => o.feeStatus === 'upi_claimed' && o.status === 'delivered')
  const cash = withFee.filter((o) => o.feeStatus === 'cash_with_rider')
  const received = withFee.filter((o) => o.feeStatus === 'received' || o.feeStatus === 'online')
  const list = filter === 'check' ? upi : filter === 'cash' ? cash : received
  const riderName = (id) => db.users.find((u) => u.id === id)?.name || 'Rider'
  const byRider = {}
  for (const o of cash) byRider[o.partnerId] = (byRider[o.partnerId] || 0) + o.deliveryFee

  async function mark(ids, msg) {
    if (!confirm(msg)) return
    setBusy(true)
    const e = await markFeesReceived(ids)
    setBusy(false)
    if (e) alert(e)
  }
  return (
    <>
      <h2 className="page-title">🏦 Delivery fees</h2>
      {!db.settings.companyUpiId && <div className="warn">Set Mee Bazar's UPI ID in ⚙️ Settings so customers pay delivery fees to Mee Bazar, not the shop.</div>}
      <div className="stats">
        <Stat icon="✅" label="Received / online" value={money(sum(received))} tone="green" />
        <Stat icon="🔎" label="UPI — check in bank" value={money(sum(upi))} />
        <Stat icon="🛵" label="Cash with riders" value={money(sum(cash))} />
      </div>
      {Object.keys(byRider).length > 0 && (
        <div className="card">
          <b>Riders holding fee cash</b>
          {Object.entries(byRider).map(([id, amt]) => (
            <div key={id} className="row">
              <span>🛵 {riderName(id)} · {money(amt)}</span>
              <button className="btn sm" disabled={busy} onClick={() => mark(cash.filter((o) => o.partnerId === id).map((o) => o.id), `${riderName(id)} paid ${money(amt)} to Mee Bazar?`)}>Rider paid</button>
            </div>
          ))}
        </div>
      )}
      <div className="chips">
        {[['check', `UPI to check (${upi.length})`], ['cash', `Cash with riders (${cash.length})`], ['done', 'Received']].map(([k, l]) => (
          <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {filter === 'check' && upi.length > 0 && (
        <button className="btn primary block" disabled={busy} onClick={() => mark(upi.map((o) => o.id), `All ${upi.length} UPI fees (${money(sum(upi))}) reached Mee Bazar's bank?`)}>Mark all {money(sum(upi))} received</button>
      )}
      {list.length === 0 && <div className="empty">Nothing here</div>}
      {list.slice(0, 200).map((o) => (
        <div key={o.id} className="card">
          <div className="row"><b>#{o.code} · {money(o.deliveryFee)}</b><small>{FEE_STATUS_LABEL[o.feeStatus] || o.feeStatus}</small></div>
          <div className="row">
            <small className="muted">{timeAgo(o.createdAt)} · {o.payment}{o.partnerId ? ` · 🛵 ${riderName(o.partnerId)}` : ''}</small>
            {['upi_claimed', 'cash_with_rider'].includes(o.feeStatus) && <button className="btn sm" disabled={busy} onClick={() => mark([o.id], `${money(o.deliveryFee)} for #${o.code} received by Mee Bazar?`)}>Received</button>}
          </div>
        </div>
      ))}
    </>
  )
}

// Rider pay: each delivered order earns riderPay; it is held riderHoldDays, then Mee Bazar
// sends it to the rider's UPI and marks it Paid. Also: shops that said "UPI money not received".
function RiderPayouts({ db }) {
  const [busy, setBusy] = useState(false)
  const hold = db.settings.riderHoldDays ?? 3
  const done = db.orders.filter((o) => o.status === 'delivered' && o.partnerId && o.riderPay != null)
  const byRider = new Map()
  for (const o of done) {
    const st = riderPayState(o, hold)
    const r = byRider.get(o.partnerId) || { ready: [], hold: 0, paid: 0 }
    if (st === 'ready') r.ready.push(o)
    else if (st === 'hold') r.hold += o.riderPay
    else if (st === 'paid') r.paid += o.riderPay
    byRider.set(o.partnerId, r)
  }
  const nameOf = (id) => db.users.find((u) => u.id === id)?.name || 'Rider'
  const phoneOf = (id) => db.users.find((u) => u.id === id)?.phone || ''
  const upiOf = (id) => db.partners.find((p) => p.id === id)?.upiId || ''
  const total = (list) => list.reduce((t, o) => t + o.riderPay, 0)
  const readyAll = [...byRider.values()].reduce((t, r) => t + total(r.ready), 0)
  const holdAll = [...byRider.values()].reduce((t, r) => t + r.hold, 0)
  async function pay(id, r) {
    const amt = total(r.ready)
    const ref = prompt(`Sent ${money(amt)} to ${nameOf(id)} (${upiOf(id) || 'no UPI ID'})?\nUPI reference / UTR (optional):`, '')
    if (ref === null) return
    setBusy(true)
    const res = await adminMarkRiderPaid(r.ready.map((o) => o.id), ref)
    setBusy(false)
    if (res.error) alert(res.error)
  }
  const disputes = db.orders.filter((o) => o.itemsPay === 'not_received')
  return (
    <>
      <h2 className="page-title">Rider pay</h2>
      <div className="stats">
        <Stat icon="✅" label="Ready to pay now" value={money(readyAll)} tone="green" />
        <Stat icon="🔒" label={`On hold (${hold} days)`} value={money(holdAll)} />
      </div>
      <small className="muted">Rider pay = ₹{db.settings.riderPayMin} for the first {db.settings.riderBaseKm} km + ₹{db.settings.riderPayPerKm}/km after, per delivered order. It becomes ready {hold} days after delivery. Send it to the rider's UPI, then tap Paid.</small>
      {byRider.size === 0 && <div className="empty">No rider earnings yet</div>}
      {[...byRider.entries()].sort((a, b) => total(b[1].ready) - total(a[1].ready)).map(([id, r]) => {
        const amt = total(r.ready)
        const upi = upiOf(id)
        const link = amt > 0 && upi ? upiPayLink({ upiId: upi, payeeName: nameOf(id), amount: amt, orderId: 'rider pay' }) : null
        return (
          <div key={id} className="card">
            <div className="row"><b>🛵 {nameOf(id)}</b><small>{phoneOf(id)}</small></div>
            <small className="muted">UPI: {upi || '— not added yet (ask the rider to add it in Profile)'}</small>
            <div className="row">
              <span>✅ Ready <b>{money(amt)}</b> ({r.ready.length} orders) · 🔒 Hold {money(r.hold)} · 💸 Paid {money(r.paid)}</span>
            </div>
            {amt > 0 && (
              <div className="actions">
                {link && <a className="btn ghost" href={link}>📲 Pay {money(amt)} by UPI</a>}
                <button className="btn primary" disabled={busy} onClick={() => pay(id, r)}>✅ Mark {money(amt)} paid</button>
              </div>
            )}
          </div>
        )
      })}
      {disputes.length > 0 && (
        <>
          <h3 className="section-title">⚠️ Shops say UPI money not received ({disputes.length})</h3>
          {disputes.map((o) => {
            const shop = db.shops.find((x) => x.id === o.shopId)
            const cust = db.users.find((u) => u.id === o.customerId)
            return (
              <div key={o.id} className="card">
                <div className="row"><b>#{o.code} · {shop?.name}</b><small>{timeAgo(o.createdAt)}</small></div>
                <small className="muted">Customer {cust?.name} · <a href={`tel:${cust?.phone}`}>📞 {cust?.phone}</a> · Shop <a href={`tel:${shop?.phone}`}>📞 {shop?.phone}</a>{o.partnerId ? ` · Rider ${nameOf(o.partnerId)}` : ''}</small>
              </div>
            )
          })}
        </>
      )}
    </>
  )
}
