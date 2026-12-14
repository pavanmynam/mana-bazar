// Area Partner app (/area): a partner admin who looks after one district /
// area for Mee Bazar. They see only their area (the database enforces it):
// shops and onboarding, orders and problems, riders. They cannot change
// settings, money or anything outside their area. Shop approval stays with
// Mee Bazar admin unless the admin allowed this partner to approve.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useStore, CATEGORIES, STATUS_LABEL, money, timeAgo, fetchMyPartner, partnerReviewShop, fetchShopPrivate, fetchAllTickets, ticketCode } from '../store'
import { StatusBadge, BottomNav, Stat, useShowMore, ShowMore } from './ui'
import { DocLink, docLabel, requiredDocs, licenceFor } from './ShopProfile'
import { areaReport } from '../areaReport'
import AreaMap from './AreaMap'
import Crm from './Crm'

export default function AreaPartner() {
  const { db } = useStore()
  const [tab, setTab] = useState('dashboard')
  const [me, setMe] = useState(null) // { partner, areas } | { error }
  useEffect(() => { fetchMyPartner().then(setMe) }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [tab])

  const areas = useMemo(() => me?.areas || [], [me])
  const target = me?.partner?.target_shops || 0
  const rep = useMemo(() => areaReport(db, areas, target), [db, areas, target])
  const areaDb = useMemo(() => ({ ...db, shops: rep.shops, orders: rep.orders }), [db, rep])

  if (!me) return <main className="page"><div className="empty">Loading…</div></main>
  if (me.error) return <main className="page"><div className="error">{me.error}</div></main>
  if (!me.partner?.active) return <main className="page"><div className="empty">Your Area Partner access is paused. Please contact Mee Bazar admin.</div></main>

  const canApprove = !!me.partner.can_approve_shops
  return (
    <>
      <main className="page wide">
        {tab === 'dashboard' && <Dashboard db={areaDb} areas={areas} rep={rep} goto={setTab} />}
        {tab === 'shops' && <Shops db={areaDb} canApprove={canApprove} />}
        {tab === 'leads' && <Crm db={areaDb} target={target} partnerMode />}
        {tab === 'orders' && <Orders db={areaDb} />}
        {tab === 'riders' && <Riders db={areaDb} />}
      </main>
      <BottomNav tab={tab} setTab={setTab} items={[
        ['dashboard', '📊', 'Dashboard'], ['shops', '🏪', `Shops${rep.pending.length ? ` (${rep.pending.length})` : ''}`],
        ['leads', '🤝', 'Leads'], ['orders', '🧾', 'Orders'], ['riders', '🛵', 'Riders'],
      ]} />
    </>
  )
}

const PROBLEM_ICON = { stuck: '⏰', rejected: '❌', cancelled: '🚫', shop_waiting: '⏳', ticket: '💬' }

function Dashboard({ db, areas, rep, goto }) {
  const [tickets, setTickets] = useState([])
  useEffect(() => { fetchAllTickets().then((t) => setTickets(t.filter((x) => x.status !== 'resolved'))) }, [])
  const problems = [
    ...rep.problems,
    ...tickets.map((t) => ({ kind: 'ticket', at: Date.parse(t.created_at), text: `Help #${ticketCode(t.id)}: ${t.subject}` })),
  ].sort((a, b) => b.at - a.at)
  const [limit, sentinel, more] = useShowMore(15, problems.length)
  return (
    <>
      <h2 className="page-title">🗺️ My Area</h2>
      {areas.length === 0
        ? <div className="warn">Mee Bazar admin hasn't marked your area yet. Once they do, your shops and orders show here.</div>
        : <small className="muted">{areas.map((a) => a.name).join(' · ')}</small>}
      <div className="card">
        <div className="row"><b>🎯 Target: {rep.target || '—'} live shops</b><b>{rep.live}{rep.target ? ` / ${rep.target}` : ''}</b></div>
        <div className="crm-progress"><span style={{ width: rep.pct + '%' }} /></div>
        <small className="muted">{rep.pct}% done · {rep.pending.length} waiting approval</small>
      </div>
      <div className="stats">
        <Stat icon="🏪" label="Live shops" value={rep.live} tone="green" />
        <Stat icon="⏳" label="Waiting approval" value={rep.pending.length} tone="orange" />
        <Stat icon="🧾" label="Orders (7 days)" value={rep.week} />
        <Stat icon="💰" label="Sales (7 days)" value={money(rep.weekSales)} tone="green" />
        <Stat icon="🚚" label="Live orders" value={rep.liveOrders} />
        <Stat icon="⚠️" label="Problems" value={problems.length} tone={problems.length ? 'orange' : undefined} />
      </div>
      {areas.length > 0 && <AreaMap areas={areas} shops={db.shops} height={300} />}

      <h3 className="section-title">⚠️ Problems to look at</h3>
      {problems.length === 0 && <div className="empty">No problems right now 👍</div>}
      {problems.slice(0, limit).map((p, i) => (
        <button key={i} className="card row tap" style={{ width: '100%', textAlign: 'left' }}
          onClick={() => goto(p.shop ? 'shops' : 'orders')}>
          <span>{PROBLEM_ICON[p.kind]} {p.text}</span><small className="muted">{timeAgo(p.at)}</small>
        </button>
      ))}
      <ShowMore shown={Math.min(limit, problems.length)} total={problems.length} sentinel={sentinel} more={more} />
    </>
  )
}

function Shops({ db, canApprove }) {
  const [filter, setFilter] = useState('pending')
  const [openId, setOpenId] = useState(null)
  const real = db.shops.filter((s) => !s.isSample)
  const list = real.filter((s) => filter === 'all' || s.status === filter).sort((a, b) => b.createdAt - a.createdAt)
  const [limit, sentinel, more] = useShowMore(30, filter)
  const open = openId && db.shops.find((s) => s.id === openId)
  return (
    <>
      <h2 className="page-title">🏪 Shops in my area</h2>
      {!canApprove && <small className="muted">You check new shops and recommend them; Mee Bazar admin gives the final approval.</small>}
      <div className="chips scroll">
        {['pending', 'approved', 'rejected', 'blocked', 'all'].map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)} ({f === 'all' ? real.length : real.filter((s) => s.status === f).length})
          </button>
        ))}
      </div>
      {open && <ShopReview s={open} owner={db.users.find((u) => u.id === open.ownerId)} canApprove={canApprove} orders={db.orders} onClose={() => setOpenId(null)} />}
      {list.length === 0 && <div className="empty">No shops here.</div>}
      {list.slice(0, limit).map((s) => {
        const c = CATEGORIES.find((x) => x.id === s.category)
        const owner = db.users.find((u) => u.id === s.ownerId)
        const n = db.orders.filter((o) => o.shopId === s.id).length
        return (
          <button key={s.id} className="card row tap" style={{ width: '100%', textAlign: 'left' }} onClick={() => { setOpenId(s.id); window.scrollTo(0, 0) }}>
            <div><b>{s.icon} {s.name}</b><br /><small className="muted">{c?.name} · {owner?.name || '—'} · {s.address}</small></div>
            <div style={{ textAlign: 'right' }}><span className={'badge sh-' + s.status}>{s.status}</span><br /><small className="muted">{n} orders · joined {timeAgo(s.createdAt)}</small></div>
          </button>
        )
      })}
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} sentinel={sentinel} more={more} />
    </>
  )
}

function ShopReview({ s, owner, canApprove, orders, onClose }) {
  const [kyc, setKyc] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (canApprove) fetchShopPrivate(s.id).then(setKyc) }, [s.id, canApprove])
  const cat = CATEGORIES.find((c) => c.id === s.category)
  const lic = licenceFor(s.category)
  const phone = s.phone || owner?.phone
  const shopOrders = orders.filter((o) => o.shopId === s.id)
  async function act(action) {
    if (action === 'reject' && !note.trim()) return alert('Write a note so the owner knows what to fix')
    const ask = { recommend: `Recommend ${s.name} to Mee Bazar admin for approval?`, approve: `Approve ${s.name}? It will go live for customers.`, reject: `Send ${s.name} back to the owner?` }[action]
    if (!confirm(ask)) return
    setBusy(true)
    const err = await partnerReviewShop(s.id, action, note.trim())
    setBusy(false)
    if (err) return alert(err)
    alert(action === 'recommend' ? 'Sent to Mee Bazar admin ✓' : 'Done ✓')
    if (action !== 'recommend') onClose()
  }
  return (
    <div className="review card">
      <div className="row"><h3>{s.icon} {s.name}</h3><button className="btn ghost sm" onClick={onClose}>✕ Close</button></div>
      <div className="review-grid">
        <div>{s.photoUrl ? <a href={s.photoUrl} target="_blank" rel="noreferrer"><img className="review-photo" src={s.photoUrl} alt="Shop" /></a>
          : <div className="review-photo empty">No shop photo yet</div>}</div>
        <div className="review-info">
          <p><b>Status:</b> <span className={'badge sh-' + s.status}>{s.status}</span> · KYC {s.kycStatus.replace('_', ' ')}</p>
          <p><b>Department:</b> {cat?.icon} {cat?.name}</p>
          <p><b>Address:</b> {s.address || '—'}</p>
          <p><b>About:</b> {s.description || <i className="muted">No description</i>}</p>
          <p><b>Owner:</b> {kyc?.legalName || owner?.name || '—'} · <a href={`tel:${phone}`}>📞 {phone}</a>
            {' '}<a href={`https://wa.me/91${String(phone || '').replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer">WhatsApp</a></p>
          {kyc && <>
            <p><b>{lic.label.replace(' (optional)', '')}:</b> {kyc[lic.key] || '—'} · <b>GST:</b> {kyc.gst || '—'}</p>
            <p><b>Documents:</b> {kyc.kycDocs.length ? kyc.kycDocs.map((d) => <Fragment key={d.path || `none-${d.type}`}><DocLink doc={d} />{' '}</Fragment>) : <i className="muted">none uploaded</i>}</p>
            {requiredDocs(s.category).filter((t) => !kyc.kycDocs.some((d) => d.type === t)).length > 0 &&
              <small className="error-text">Missing: {requiredDocs(s.category).filter((t) => !kyc.kycDocs.some((d) => d.type === t)).map(docLabel).join(', ')}</small>}
          </>}
          <p><b>Orders:</b> {shopOrders.length} · delivered {shopOrders.filter((o) => o.status === 'delivered').length} · rating {s.rating}</p>
        </div>
      </div>
      {s.status === 'pending' && (
        <>
          <p className="muted">Visit or call the shop: check the name board photo, address and the owner's phone. Then:</p>
          <label>Note (for admin / owner)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Visited shop, owner verified, documents OK" /></label>
          <div className="actions">
            {canApprove && <button className="btn ghost" disabled={busy} onClick={() => act('reject')}>Send back to owner</button>}
            <button className={'btn ' + (canApprove ? '' : 'primary')} disabled={busy} onClick={() => act('recommend')}>👍 Recommend to admin</button>
            {canApprove && <button className="btn primary" disabled={busy} onClick={() => act('approve')}>✅ Approve shop</button>}
          </div>
        </>
      )}
    </div>
  )
}

function Orders({ db }) {
  const [status, setStatus] = useState('all')
  const list = db.orders.filter((o) => status === 'all' || o.status === status)
  const [limit, sentinel, more] = useShowMore(40, status)
  return (
    <>
      <h2 className="page-title">🧾 Orders in my area</h2>
      <select className="filter" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="all">All statuses ({db.orders.length})</option>
        {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v} ({db.orders.filter((o) => o.status === k).length})</option>)}
      </select>
      {list.length === 0 && <div className="empty">No orders here.</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Order</th><th>Shop</th><th>Customer</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((o) => {
              const shop = db.shops.find((s) => s.id === o.shopId)
              const cust = db.users.find((u) => u.id === o.customerId)
              const rider = o.partnerId && db.users.find((u) => u.id === o.partnerId)
              return (
                <tr key={o.id}>
                  <td><b>#{o.code}</b><br /><small className="muted">{timeAgo(o.createdAt)}</small></td>
                  <td>{shop?.icon} {shop?.name}{rider && <><br /><small className="muted">🛵 {rider.name}</small></>}</td>
                  <td>{cust?.name}<br /><a href={`tel:${cust?.phone}`}><small>{cust?.phone}</small></a></td>
                  <td>{money(o.total)}<br /><small className="muted">{o.payment}</small></td>
                  <td><StatusBadge s={o.status} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} sentinel={sentinel} more={more} />
    </>
  )
}

function Riders({ db }) {
  const done = (id) => db.orders.filter((o) => o.partnerId === id && o.status === 'delivered').length
  const active = (id) => db.orders.filter((o) => o.partnerId === id && !['delivered', 'cancelled', 'rejected'].includes(o.status)).length
  const list = [...db.partners].sort((a, b) => b.online - a.online || done(b.id) - done(a.id))
  return (
    <>
      <h2 className="page-title">🛵 Riders in my area</h2>
      <small className="muted">Riders who delivered from shops in your area.</small>
      {list.length === 0 && <div className="empty">No riders have delivered in your area yet.</div>}
      {list.map((p) => {
        const u = db.users.find((x) => x.id === p.id)
        return (
          <div key={p.id} className="card row">
            <div><b>{u?.name || 'Rider'}</b><br /><a href={`tel:${u?.phone}`}>📞 {u?.phone}</a> <small className="muted">· {p.vehicleType}</small></div>
            <div style={{ textAlign: 'right' }}>{p.online ? <span className="badge sh-approved">Online</span> : <span className="badge">Offline</span>}
              <br /><small className="muted">{done(p.id)} delivered{active(p.id) ? ` · ${active(p.id)} active` : ''}</small></div>
          </div>
        )
      })}
    </>
  )
}

