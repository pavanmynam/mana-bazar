import { useEffect, useMemo, useState } from 'react'
import { fetchSalesStaff, adminSetSales } from '../store'
import { Stat } from './ui'

// Admin: sales team. Add a salesman (a customer account), see each salesman's
// shops — today, this week, total, live (approved) and how many items they added.
const SALES_LINK = 'https://meebazar.shop/sales'
const dayKey = (t) => new Date(t).toDateString()

export default function AdminSales({ db }) {
  const [staff, setStaff] = useState(null)
  const [tick, setTick] = useState(0)
  useEffect(() => { fetchSalesStaff().then(setStaff) }, [tick])
  const reload = () => setTick((n) => n + 1)

  const today = dayKey(Date.now())
  const weekAgo = Date.now() - 7 * 86400000
  const itemsOf = useMemo(() => {
    const m = new Map()
    for (const p of db.products) m.set(p.shopId, (m.get(p.shopId) || 0) + 1)
    return m
  }, [db.products])
  const rows = (staff || []).map((t) => {
    const u = db.users.find((x) => x.id === t.id)
    const shops = db.shops.filter((s) => s.onboardedBy === t.id)
    return {
      t, u, shops,
      today: shops.filter((s) => dayKey(s.createdAt) === today).length,
      week: shops.filter((s) => s.createdAt >= weekAgo).length,
      live: shops.filter((s) => s.status === 'approved').length,
      items: shops.reduce((n, s) => n + (itemsOf.get(s.id) || 0), 0),
      empty: shops.filter((s) => !itemsOf.get(s.id)).length,
    }
  }).sort((a, b) => b.week - a.week || b.shops.length - a.shops.length)
  const all = db.shops.filter((s) => s.onboardedBy)

  return (
    <>
      <h2 className="page-title">🧑‍💼 Sales team</h2>
      <div className="stats">
        <Stat icon="📅" label="Shops today" value={all.filter((s) => dayKey(s.createdAt) === today).length} tone="green" />
        <Stat icon="🗓️" label="Last 7 days" value={all.filter((s) => s.createdAt >= weekAgo).length} />
        <Stat icon="🏪" label="Total by sales" value={all.length} />
        <Stat icon="⏳" label="Waiting approval" value={all.filter((s) => s.status === 'pending').length} tone="orange" />
      </div>

      <AddSalesman db={db} onDone={reload} />

      <h3 className="section-title">Salesmen <small>· {rows.filter((r) => r.t.active).length} active</small></h3>
      {staff === null && <div className="empty">Loading…</div>}
      {staff && rows.length === 0 && <div className="empty">No salesmen yet. Add one above.</div>}
      {rows.map(({ t, u, shops, today: td, week, live, items, empty }) => (
        <div key={t.id} className="card">
          <div className="row">
            <b>{u?.name || 'Salesman'} {!t.active && <small className="muted">(paused)</small>}</b>
            <small className="muted">📞 {u?.phone}</small>
          </div>
          <div className="job-meta">
            <span>Today <b>{td}</b></span>
            <span>7 days <b>{week}</b></span>
            <span>Total <b>{shops.length}</b>{t.target_shops ? ` / ${t.target_shops}` : ''}</span>
            <span>Live <b>{live}</b></span>
            <span>📦 {items} items</span>
            {empty > 0 && <span className="error-text">⚠️ {empty} shop{empty > 1 ? 's' : ''} with no items</span>}
          </div>
          {shops.length > 0 && (
            <details>
              <summary>Shops ({shops.length})</summary>
              {shops.slice().sort((a, b) => b.createdAt - a.createdAt).map((s) => (
                <div key={s.id} className="row" style={{ padding: '4px 0' }}>
                  <small>{s.icon} {s.name} · {new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small>
                  <small className="muted">{s.status} · {itemsOf.get(s.id) || 0} items</small>
                </div>
              ))}
            </details>
          )}
          <div className="actions">
            {t.active
              ? <button className="btn ghost sm" onClick={async () => { if (!confirm(`Remove ${u?.name} from the sales team? Their account becomes a normal customer account again.`)) return; const e = await adminSetSales(t.id, false); if (e) alert(e); reload() }}>Remove salesman</button>
              : <button className="btn sm" onClick={async () => { const e = await adminSetSales(t.id, true, t.target_shops); if (e) alert(e); reload() }}>Make active again</button>}
          </div>
        </div>
      ))}
    </>
  )
}

function AddSalesman({ db, onDone }) {
  const [phone, setPhone] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const digits = phone.replace(/\D/g, '').slice(-10)
  const match = digits.length === 10 ? db.users.find((u) => String(u.phone || '').replace(/\D/g, '').slice(-10) === digits && ['customer', 'sales'].includes(u.role)) : null
  const other = digits.length === 10 && !match ? db.users.find((u) => String(u.phone || '').replace(/\D/g, '').slice(-10) === digits) : null
  async function add() {
    if (!match) return
    if (!confirm(`Make ${match.name} (${match.phone}) a salesman? They log in at ${SALES_LINK} with the same mobile and password.`)) return
    setBusy(true)
    const err = await adminSetSales(match.id, true, Number(target) || 0)
    setBusy(false)
    if (err) return alert(err)
    setPhone(''); setTarget(''); onDone()
  }
  return (
    <div className="card form">
      <h3 style={{ marginTop: 0 }}>➕ Add salesman</h3>
      <small className="muted">1. The person creates a normal customer account at meebazar.shop. 2. Find them here and add. 3. They log in at <b>{SALES_LINK}</b> with the same mobile + password.</small>
      <div className="grid2">
        <label>Their mobile number<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" /></label>
        <label>Shop target<input type="number" min="0" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 100" /></label>
      </div>
      {digits.length === 10 && !match && !other && <small className="error-text">No account with this number. Ask them to create a customer account first.</small>}
      {other && <small className="error-text">{other.name} has a {other.role} account with this number. Use a customer account.</small>}
      {match && <p>Found: <b>{match.name}</b> · {match.phone}{match.role === 'sales' ? ' (already salesman — saves the target)' : ''}</p>}
      <button className="btn primary" disabled={busy || !match} onClick={add}>{busy ? 'Adding…' : 'Make salesman'}</button>
      <button className="btn ghost" style={{ marginLeft: 8 }} onClick={() => { navigator.clipboard?.writeText(SALES_LINK); alert('Copied: ' + SALES_LINK) }}>Copy salesman login link</button>
    </div>
  )
}
