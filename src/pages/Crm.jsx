// Admin CRM: grow and look after shops and customers.
//  🏪 Shops      – onboarding pipeline for new shops (target 1000) + health of shops already on the app
//  🧑 Customers  – segments (new / repeat / loyal / sleeping / never ordered), history, notes
//  📅 Follow-ups – every reminder due today or overdue, in one list
import { useState, useEffect, useMemo } from 'react'
import { CATEGORIES, LEAD_STAGES, fetchCrm, saveLead, deleteLead, addCrmNote, setCrmNoteDone, money, timeAgo, toWaNumber } from '../store'
import { Stat, useShowMore, ShowMore } from './ui'

const TARGET_SHOPS = 1000
const DAY = 864e5
const today = () => new Date().toISOString().slice(0, 10)
const isDue = (d) => d && d <= today()
const fmtDay = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''
const stageLabel = (k) => LEAD_STAGES.find(([s]) => s === k)?.[1] || k
const has = (q, ...vals) => !q || vals.some((v) => String(v || '').toLowerCase().includes(q))

function Contact({ phone, text }) {
  if (!phone) return null
  const wa = `https://wa.me/${toWaNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`
  return <span className="nowrap"><a href={`tel:${phone}`}>📞 {phone}</a> · <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a></span>
}

// Notes + follow-up reminder for one lead / shop / customer.
function Notes({ crm, partyType, partyId, reload }) {
  const [body, setBody] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const list = crm.notes.filter((n) => n.party_type === partyType && n.party_id === partyId)
  async function add() {
    if (!body.trim()) return
    setBusy(true)
    const err = await addCrmNote({ partyType, partyId, body: body.trim(), followUpOn: date })
    setBusy(false)
    if (err) return alert(err)
    setBody(''); setDate(''); reload()
  }
  return (
    <div className="crm-notes">
      {list.map((n) => (
        <div key={n.id} className={'crm-note' + (n.done ? ' done' : '')}>
          <span>{n.body}</span>
          <small className="muted">{timeAgo(Date.parse(n.created_at))}{n.follow_up_on && <> · 📅 {fmtDay(n.follow_up_on)}{!n.done && isDue(n.follow_up_on) && <b className="crm-due"> due</b>}</>}</small>
          {n.follow_up_on && <button className="btn ghost sm" onClick={async () => { const e = await setCrmNoteDone(n.id, !n.done); if (e) alert(e); else reload() }}>{n.done ? '↩︎ Undo' : '✓ Done'}</button>}
        </div>
      ))}
      <div className="crm-add-note">
        <input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add note (e.g. Called, wants demo on Monday)" />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} title="Follow-up date (optional)" />
        <button className="btn primary sm" disabled={busy || !body.trim()} onClick={add}>Add</button>
      </div>
    </div>
  )
}

// partnerMode: an Area Partner's own leads + shops in their area (db is
// already cut down to the area), with their own target and no Customers view.
export default function Crm({ db, target = TARGET_SHOPS, partnerMode = false }) {
  const [view, setView] = useState('shops')
  const [crm, setCrm] = useState(null)
  const [err, setErr] = useState('')
  const reload = () => fetchCrm().then((r) => { if (r.error) setErr(r.error); else { setErr(''); setCrm(r) } })
  useEffect(() => { reload() }, [])

  const dueCount = crm ? crm.leads.filter((l) => !['signed_up', 'lost'].includes(l.stage) && isDue(l.follow_up_on)).length
    + crm.notes.filter((n) => !n.done && isDue(n.follow_up_on)).length : 0

  return (
    <>
      <div className="row"><h2 className="page-title">🤝 CRM</h2><button className="btn sm" onClick={reload}>↻ Refresh</button></div>
      <div className="chips">
        {[['shops', '🏪 Shops'], !partnerMode && ['customers', '🧑 Customers'], ['followups', `📅 Follow-ups${dueCount ? ` (${dueCount})` : ''}`]].filter(Boolean).map(([k, l]) => (
          <button key={k} className={view === k ? 'active' : ''} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      {!err && !crm && <div className="empty">Loading…</div>}
      {crm && view === 'shops' && <ShopsCrm db={db} crm={crm} reload={reload} target={target} />}
      {crm && view === 'customers' && !partnerMode && <CustomersCrm db={db} crm={crm} reload={reload} />}
      {crm && view === 'followups' && <FollowUps db={db} crm={crm} reload={reload} />}
    </>
  )
}

// ---------------------------------------------------------------- shops
const EMPTY_LEAD = { shop_name: '', owner_name: '', phone: '', area: '', category_id: '', stage: 'new', follow_up_on: '' }

function LeadForm({ initial, onDone }) {
  const [f, setF] = useState({ ...EMPTY_LEAD, ...initial, follow_up_on: initial?.follow_up_on || '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function save() {
    if (!f.shop_name.trim()) return alert('Shop name is needed')
    setBusy(true)
    const { id, shop_name, owner_name, phone, area, category_id, stage, follow_up_on } = f
    const err = await saveLead({ id, shop_name: shop_name.trim(), owner_name, phone: phone.replace(/\D/g, '').slice(-10), area, category_id: category_id || null, stage, follow_up_on: follow_up_on || null })
    setBusy(false)
    if (err) return alert(err)
    onDone(true)
  }
  return (
    <div className="card form">
      <h3>{f.id ? 'Edit lead' : '➕ New shop lead'}</h3>
      <div className="grid2">
        <label>Shop name<input value={f.shop_name} onChange={set('shop_name')} placeholder="Sri Lakshmi Kirana" /></label>
        <label>Owner name<input value={f.owner_name || ''} onChange={set('owner_name')} /></label>
        <label>Mobile<input type="tel" value={f.phone || ''} onChange={set('phone')} placeholder="10-digit number" /></label>
        <label>Area / street<input value={f.area || ''} onChange={set('area')} placeholder="Nagole, Bandlaguda…" /></label>
        <label>Department
          <select value={f.category_id || ''} onChange={set('category_id')}>
            <option value="">—</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </label>
        <label>Stage
          <select value={f.stage} onChange={set('stage')}>{LEAD_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label>Next follow-up<input type="date" value={f.follow_up_on} onChange={set('follow_up_on')} /></label>
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={() => onDone(false)}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  )
}

function ShopsCrm({ db, crm, reload, target = TARGET_SHOPS }) {
  const [mode, setMode] = useState('leads')
  const [stage, setStage] = useState('open')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null) // null | {} (new) | lead
  const [openId, setOpenId] = useState(null)
  const query = q.trim().toLowerCase()

  const realShops = db.shops.filter((s) => !s.isSample)
  const live = realShops.filter((s) => s.status === 'approved').length
  const pct = target ? Math.min(100, Math.round((live / target) * 100)) : 0

  const leads = crm.leads.filter((l) =>
    (stage === 'all' || (stage === 'open' ? !['signed_up', 'lost'].includes(l.stage) : l.stage === stage))
    && has(query, l.shop_name, l.owner_name, l.phone, l.area))
    .sort((a, b) => (a.follow_up_on || '9999').localeCompare(b.follow_up_on || '9999'))

  // Health of shops already on the app (last 30 days).
  const health = useMemo(() => {
    const since = Date.now() - 30 * DAY
    const m = new Map()
    for (const o of db.orders) {
      const r = m.get(o.shopId) || { orders30: 0, sales30: 0, last: 0, total: 0 }
      r.total++
      r.last = Math.max(r.last, o.createdAt)
      if (o.createdAt >= since) { r.orders30++; if (o.status === 'delivered') r.sales30 += o.itemTotal }
      m.set(o.shopId, r)
    }
    return m
  }, [db.orders])
  const [shopF, setShopF] = useState('all')
  const shopRows = realShops.map((s) => {
    const h = health.get(s.id) || { orders30: 0, sales30: 0, last: 0, total: 0 }
    const flag = s.status === 'pending' ? 'pending' : s.status === 'blocked' ? 'blocked'
      : !h.total ? 'no_orders' : h.orders30 === 0 ? 'sleeping' : 'active'
    return { s, h, flag }
  }).filter((r) => (shopF === 'all' || r.flag === shopF) && has(query, r.s.name, r.s.phone, r.s.address))
    .sort((a, b) => b.h.sales30 - a.h.sales30)
  const [limit, sentinel, more] = useShowMore(30, `${mode}|${stage}|${shopF}|${query}`)
  const FLAG = { active: ['🟢', 'Active'], sleeping: ['😴', 'No orders 30d'], no_orders: ['🆕', 'No orders yet'], pending: ['⏳', 'Pending approval'], blocked: ['⛔', 'Blocked'] }
  const flagCount = (f) => realShops.filter((s) => {
    const h = health.get(s.id)
    const fl = s.status === 'pending' ? 'pending' : s.status === 'blocked' ? 'blocked' : !h ? 'no_orders' : h.orders30 === 0 ? 'sleeping' : 'active'
    return fl === f
  }).length

  return (
    <>
      <div className="card">
        <div className="row"><b>🎯 Goal: {target} live shops</b><b>{live} / {target}</b></div>
        <div className="crm-progress"><span style={{ width: pct + '%' }} /></div>
        <small className="muted">{pct}% done · {crm.leads.filter((l) => !['signed_up', 'lost'].includes(l.stage)).length} leads in pipeline · {realShops.filter((s) => s.status === 'pending').length} waiting approval</small>
      </div>
      <div className="stats">
        {LEAD_STAGES.map(([k, l]) => <Stat key={k} icon={l.split(' ')[0]} label={l.slice(l.indexOf(' ') + 1)} value={crm.leads.filter((x) => x.stage === k).length} />)}
      </div>

      <div className="chips">
        <button className={mode === 'leads' ? 'active' : ''} onClick={() => setMode('leads')}>Leads (not on app yet)</button>
        <button className={mode === 'onapp' ? 'active' : ''} onClick={() => setMode('onapp')}>Shops on app ({realShops.length})</button>
      </div>
      <input className="filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search name, phone, area" />

      {mode === 'leads' && (
        <>
          {editing ? <LeadForm initial={editing} onDone={(ok) => { setEditing(null); if (ok) reload() }} />
            : <button className="btn primary" onClick={() => setEditing({})}>➕ Add shop lead</button>}
          <div className="chips scroll" style={{ marginTop: 12 }}>
            {[['open', 'Open'], ...LEAD_STAGES, ['all', 'All']].map(([k, l]) => <button key={k} className={stage === k ? 'active' : ''} onClick={() => setStage(k)}>{l}</button>)}
          </div>
          {leads.length === 0 && <div className="empty">No leads here. Add shops you visit or call — track them till they join.</div>}
          {leads.slice(0, limit).map((l) => {
            const cat = CATEGORIES.find((c) => c.id === l.category_id)
            const open = openId === l.id
            return (
              <div key={l.id} className="card">
                <div className="row tap" onClick={() => setOpenId(open ? null : l.id)}>
                  <div><b>{cat?.icon || '🏪'} {l.shop_name}</b><br /><small className="muted">{[l.owner_name, l.area, cat?.name].filter(Boolean).join(' · ')}</small></div>
                  <div style={{ textAlign: 'right' }}><span className={'badge crm-' + l.stage}>{stageLabel(l.stage)}</span>
                    {l.follow_up_on && <><br /><small className={isDue(l.follow_up_on) && !['signed_up', 'lost'].includes(l.stage) ? 'crm-due' : 'muted'}>📅 {fmtDay(l.follow_up_on)}</small></>}</div>
                </div>
                <Contact phone={l.phone} text={`Namaste ${l.owner_name || ''} garu, Mee Bazar nundi. Mee shop ni free ga online lo pettandi — www.meebazar.shop/partner`} />
                {open && (
                  <>
                    <div className="chips scroll" style={{ marginTop: 10 }}>
                      {LEAD_STAGES.map(([k, lbl]) => <button key={k} className={l.stage === k ? 'active' : ''} onClick={async () => { const e = await saveLead({ id: l.id, stage: k }); if (e) alert(e); else reload() }}>{lbl}</button>)}
                    </div>
                    <Notes crm={crm} partyType="lead" partyId={l.id} reload={reload} />
                    <div className="actions">
                      <button className="btn ghost sm" onClick={async () => { if (confirm(`Delete lead ${l.shop_name}?`)) { const e = await deleteLead(l.id); if (e) alert(e); else reload() } }}>🗑 Delete</button>
                      <button className="btn sm" onClick={() => { setEditing(l); window.scrollTo(0, 0) }}>✏️ Edit</button>
                    </div>
                  </>
                )}
              </div>
            )
          })}
          <ShowMore shown={Math.min(limit, leads.length)} total={leads.length} sentinel={sentinel} more={more} />
        </>
      )}

      {mode === 'onapp' && (
        <>
          <div className="chips scroll">
            {[['all', 'All'], ...Object.entries(FLAG).map(([k, [i, l]]) => [k, `${i} ${l} (${flagCount(k)})`])].map(([k, l]) => <button key={k} className={shopF === k ? 'active' : ''} onClick={() => setShopF(k)}>{l}</button>)}
          </div>
          {shopRows.length === 0 && <div className="empty">No shops here</div>}
          {shopRows.slice(0, limit).map(({ s, h, flag }) => {
            const open = openId === s.id
            const owner = db.users.find((u) => u.id === s.ownerId)
            return (
              <div key={s.id} className="card">
                <div className="row tap" onClick={() => setOpenId(open ? null : s.id)}>
                  <div><b>{s.icon} {s.name}</b><br /><small className="muted">{owner?.name}{s.address ? ' · ' + s.address : ''}</small></div>
                  <div style={{ textAlign: 'right' }}><small>{FLAG[flag][0]} {FLAG[flag][1]}</small><br /><small className="muted">{h.orders30} orders · {money(h.sales30)} (30d)</small></div>
                </div>
                <Contact phone={s.phone || owner?.phone} />
                {open && (
                  <>
                    <p className="muted" style={{ margin: '8px 0' }}>
                      Total orders: <b>{h.total}</b> · Last order: <b>{h.last ? timeAgo(h.last) : 'never'}</b>  · {s.open ? 'Open now' : 'Closed now'}
                    </p>
                    <Notes crm={crm} partyType="shop" partyId={s.id} reload={reload} />
                  </>
                )}
              </div>
            )
          })}
          <ShowMore shown={Math.min(limit, shopRows.length)} total={shopRows.length} sentinel={sentinel} more={more} />
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------- customers
const SEGMENTS = [
  ['all', '👥 All'], ['new', '🆕 New (1 order)'], ['repeat', '🔁 Repeat (2–4)'], ['loyal', '⭐ Loyal (5+)'],
  ['sleeping', '😴 Sleeping (30d+)'], ['never', '🛒 Never ordered'],
]

function CustomersCrm({ db, crm, reload }) {
  const [seg, setSeg] = useState('all')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState(null)
  const query = q.trim().toLowerCase()

  const rows = useMemo(() => {
    const m = new Map()
    for (const o of db.orders) {
      const r = m.get(o.customerId) || { orders: 0, spent: 0, last: 0, cancelled: 0, shops: new Map() }
      r.orders++
      if (o.status === 'delivered') r.spent += o.total
      if (['cancelled', 'rejected'].includes(o.status)) r.cancelled++
      r.last = Math.max(r.last, o.createdAt)
      r.shops.set(o.shopId, (r.shops.get(o.shopId) || 0) + 1)
      m.set(o.customerId, r)
    }
    const sleepBefore = Date.now() - 30 * DAY
    return db.users.filter((u) => u.role === 'customer').map((u) => {
      const s = m.get(u.id) || { orders: 0, spent: 0, last: 0, cancelled: 0, shops: new Map() }
      const segment = s.orders === 0 ? 'never' : s.last < sleepBefore ? 'sleeping' : s.orders >= 5 ? 'loyal' : s.orders >= 2 ? 'repeat' : 'new'
      return { u, ...s, segment }
    })
  }, [db.orders, db.users])

  const list = rows.filter((r) => (seg === 'all' || r.segment === seg) && has(query, r.u.name, r.u.phone, r.u.address))
    .sort((a, b) => b.spent - a.spent || b.last - a.last)
  const [limit, sentinel, more] = useShowMore(30, `${seg}|${query}`)
  const count = (k) => k === 'all' ? rows.length : rows.filter((r) => r.segment === k).length
  const buyers = rows.filter((r) => r.orders > 0)
  const repeatRate = buyers.length ? Math.round((buyers.filter((r) => r.orders >= 2).length / buyers.length) * 100) : 0
  const shopName = (id) => db.shops.find((s) => s.id === id)?.name || 'Shop'
  const MSG = {
    sleeping: 'Namaste! Mee Bazar lo mee kosam kotha offers unnayi 🎁 Malli order cheyyandi: www.meebazar.shop',
    never: 'Namaste! Mee Bazar lo mee daggara unna shops nundi 30 min lo delivery 🛵 First order try cheyyandi: www.meebazar.shop',
  }

  return (
    <>
      <div className="stats">
        <Stat icon="👥" label="Customers" value={rows.length} />
        <Stat icon="🛍️" label="Ordered at least once" value={buyers.length} tone="green" />
        <Stat icon="🔁" label="Repeat rate" value={repeatRate + '%'} tone="orange" />
        <Stat icon="😴" label="Sleeping (30d+)" value={count('sleeping')} />
      </div>
      <input className="filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search name, phone, address" />
      <div className="chips scroll">
        {SEGMENTS.map(([k, l]) => <button key={k} className={seg === k ? 'active' : ''} onClick={() => setSeg(k)}>{l} ({count(k)})</button>)}
      </div>
      {list.length === 0 && <div className="empty">No customers here</div>}
      {list.slice(0, limit).map((r) => {
        const open = openId === r.u.id
        const label = SEGMENTS.find(([k]) => k === r.segment)?.[1]
        const noteCount = crm.notes.filter((n) => n.party_type === 'customer' && n.party_id === r.u.id).length
        return (
          <div key={r.u.id} className="card">
            <div className="row tap" onClick={() => setOpenId(open ? null : r.u.id)}>
              <div><b>{r.u.name}</b>{!r.u.active && <small className="badge sh-blocked">blocked</small>}<br /><small className="muted">{r.u.address || '—'}</small></div>
              <div style={{ textAlign: 'right' }}><small>{label}</small><br /><small className="muted">{r.orders} orders · {money(r.spent)}</small></div>
            </div>
            <Contact phone={r.u.phone} text={MSG[r.segment]} />
            {open && (
              <>
                <p className="muted" style={{ margin: '8px 0' }}>
                  Last order: <b>{r.last ? timeAgo(r.last) : 'never'}</b> · Cancelled: <b>{r.cancelled}</b>{noteCount ? <> · Notes: <b>{noteCount}</b></> : null}
                  {r.shops.size > 0 && <><br />Favourite shops: {[...r.shops.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => `${shopName(id)} (${n})`).join(', ')}</>}
                </p>
                <Notes crm={crm} partyType="customer" partyId={r.u.id} reload={reload} />
              </>
            )}
          </div>
        )
      })}
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} sentinel={sentinel} more={more} />
    </>
  )
}

// ---------------------------------------------------------------- follow-ups
function FollowUps({ db, crm, reload }) {
  const [range, setRange] = useState('due')
  const until = range === 'due' ? today() : new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10)
  const nameOf = (type, id) => {
    if (type === 'lead') { const l = crm.leads.find((x) => x.id === id); return l && { icon: '🎯', name: l.shop_name, phone: l.phone } }
    if (type === 'shop') { const s = db.shops.find((x) => x.id === id); return s && { icon: s.icon || '🏪', name: s.name, phone: s.phone } }
    const u = db.users.find((x) => x.id === id); return u && { icon: '🧑', name: u.name, phone: u.phone }
  }
  const items = [
    ...crm.leads.filter((l) => l.follow_up_on && l.follow_up_on <= until && !['signed_up', 'lost'].includes(l.stage))
      .map((l) => ({ key: 'l' + l.id, date: l.follow_up_on, who: nameOf('lead', l.id), text: `Lead · ${stageLabel(l.stage)}`, lead: l })),
    ...crm.notes.filter((n) => !n.done && n.follow_up_on && n.follow_up_on <= until)
      .map((n) => ({ key: 'n' + n.id, date: n.follow_up_on, who: nameOf(n.party_type, n.party_id), text: n.body, note: n })),
  ].sort((a, b) => a.date.localeCompare(b.date))

  async function doneLead(l) {
    const next = prompt(`Next follow-up for ${l.shop_name}? (YYYY-MM-DD, leave empty for none)`, '')
    if (next === null) return
    const e = await saveLead({ id: l.id, follow_up_on: next.trim() || null })
    if (e) alert(e); else reload()
  }
  return (
    <>
      <div className="chips">
        <button className={range === 'due' ? 'active' : ''} onClick={() => setRange('due')}>Today &amp; overdue</button>
        <button className={range === 'week' ? 'active' : ''} onClick={() => setRange('week')}>Next 7 days</button>
      </div>
      {items.length === 0 && <div className="empty">Nothing to follow up 🎉</div>}
      {items.map((it) => (
        <div key={it.key} className="card">
          <div className="row">
            <div><b>{it.who?.icon} {it.who?.name || 'Removed'}</b><br /><small>{it.text}</small></div>
            <small className={isDue(it.date) ? 'crm-due' : 'muted'}>📅 {fmtDay(it.date)}</small>
          </div>
          <div className="row">
            <Contact phone={it.who?.phone} />
            {it.note
              ? <button className="btn primary sm" onClick={async () => { const e = await setCrmNoteDone(it.note.id, true); if (e) alert(e); else reload() }}>✓ Done</button>
              : <button className="btn primary sm" onClick={() => doneLead(it.lead)}>✓ Done</button>}
          </div>
        </div>
      ))}
    </>
  )
}
