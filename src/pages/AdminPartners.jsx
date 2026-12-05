// Admin → 🗺️ Partners: Area Partners (partner admins for a district / area).
// Add a partner, mark their area on the map, give a shop target, watch
// their progress, problems and everything they did. Main power stays here:
// shop approval is the admin's unless switched on for a partner.
import { useEffect, useMemo, useState } from 'react'
import {
  fetchPartnersAdmin, adminSetAreaPartner, updateAreaPartner, saveArea, deleteArea, updateShop, money, timeAgo,
} from '../store'
import { searchPlaces, areaSummary, inAnyArea } from '../geo'
import { areaReport } from '../areaReport'
import AreaMap from './AreaMap'

const AREA_LINK = 'https://www.meebazar.shop/area'
const ACTION = {
  lead_added: '➕ Added lead', lead_updated: '✏️ Updated lead', note: '📝 Note', shop_recommend: '👍 Recommended shop',
  shop_approve: '✅ Approved shop', shop_reject: '↩️ Sent shop back',
}

export default function AdminPartners({ db }) {
  const [data, setData] = useState(null)
  const [openId, setOpenId] = useState(null)
  const reload = () => fetchPartnersAdmin().then(setData)
  useEffect(() => { reload() }, [])

  if (!data) return <div className="empty">Loading…</div>
  if (data.error) return <><h2 className="page-title">🗺️ Area Partners</h2><div className="error">{data.error}</div></>

  const name = (id) => db.users.find((u) => u.id === id)?.name || 'Partner'
  // Shops a partner recommended that are still waiting for the admin.
  const seen = new Set()
  const recommended = data.activity.filter((a) => {
    if (a.action !== 'shop_recommend' || seen.has(a.shop_id)) return false
    seen.add(a.shop_id)
    return db.shops.find((s) => s.id === a.shop_id)?.status === 'pending'
  })

  return (
    <>
      <div className="row"><h2 className="page-title">🗺️ Area Partners</h2><button className="btn sm" onClick={reload}>↻ Refresh</button></div>
      <small className="muted">Give a district or area to a person: they see only that area's shops, leads, orders and problems. Settings, money and approvals stay with you.</small>
      <AddPartner db={db} onDone={reload} />

      {recommended.length > 0 && (
        <>
          <h3 className="section-title">👍 Shops recommended by partners ({recommended.length})</h3>
          {recommended.map((a) => {
            const s = db.shops.find((x) => x.id === a.shop_id)
            return (
              <div key={a.id} className="card row">
                <div><b>{s.icon} {s.name}</b><br /><small className="muted">by {name(a.partner_id)} · {timeAgo(Date.parse(a.created_at))}{a.detail?.includes(' — ') ? ` · “${a.detail.split(' — ').slice(1).join(' — ')}”` : ''}</small></div>
                <button className="btn primary sm" onClick={async () => {
                  if (!confirm(`Approve ${s.name}? It goes live for customers.`)) return
                  await updateShop(s.id, { status: 'approved', kycStatus: 'verified', kycNote: '' }); reload()
                }}>✅ Approve</button>
              </div>
            )
          })}
        </>
      )}

      <h3 className="section-title">Partners ({data.partners.length})</h3>
      {data.partners.length === 0 && <div className="empty">No Area Partners yet. Add one above.</div>}
      {data.partners.map((p) => {
        const u = db.users.find((x) => x.id === p.id)
        const areas = data.areas.filter((a) => a.partner_id === p.id)
        const rep = areaReport(db, areas, p.target_shops)
        const open = openId === p.id
        return (
          <div key={p.id} className="card">
            <div className="row tap" onClick={() => setOpenId(open ? null : p.id)}>
              <div><b>🗺️ {u?.name || 'Partner'}</b> {!p.active && <span className="badge sh-blocked">paused</span>}{p.can_approve_shops && <span className="badge sh-approved">can approve</span>}
                <br /><small className="muted">{u?.phone} · {areas.length ? areas.map((a) => a.name).join(', ') : 'no area yet'}</small></div>
              <div style={{ textAlign: 'right' }}><b>{rep.live}{p.target_shops ? ` / ${p.target_shops}` : ''}</b><br /><small className="muted">live shops</small></div>
            </div>
            <div className="crm-progress"><span style={{ width: rep.pct + '%' }} /></div>
            <small className="muted">{rep.pct}% · ⏳ {rep.pending.length} waiting · 🧾 {rep.week} orders / {money(rep.weekSales)} (7d) · ⚠️ {rep.problems.length} problems</small>
            {open && <ManagePartner p={p} user={u} areas={areas} rep={rep} db={db}
              activity={data.activity.filter((a) => a.partner_id === p.id)} reload={reload} />}
          </div>
        )
      })}
    </>
  )
}

function AddPartner({ db, onDone }) {
  const [phone, setPhone] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const digits = phone.replace(/\D/g, '').slice(-10)
  const match = digits.length === 10 ? db.users.find((u) => String(u.phone || '').replace(/\D/g, '').slice(-10) === digits) : null
  async function add() {
    if (!match) return
    if (!confirm(`Make ${match.name} (${match.phone}) an Area Partner? They will log in at ${AREA_LINK} with the same mobile and password.`)) return
    setBusy(true)
    const err = await adminSetAreaPartner(match.id, true, Number(target) || 0)
    setBusy(false)
    if (err) return alert(err)
    setPhone(''); setTarget(''); onDone()
  }
  return (
    <div className="card form">
      <h3 style={{ marginTop: 0 }}>➕ Add Area Partner</h3>
      <small className="muted">1. The person creates a normal customer account at meebazar.shop with their mobile. 2. Find them here and add. 3. They log in at <b>{AREA_LINK}</b> with the same mobile + password.</small>
      <div className="grid2">
        <label>Their mobile number<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" /></label>
        <label>Shop target<input type="number" min="0" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 5000" /></label>
      </div>
      {digits.length === 10 && !match && <small className="error-text">No account with this number. Ask them to create a customer account first.</small>}
      {match && match.role !== 'customer' && <small className="error-text">{match.name} is a {match.role === 'area_partner' ? 'partner already' : match.role + ' account'}. Use a customer account (a different mobile).</small>}
      {match && match.role === 'customer' && <p>Found: <b>{match.name}</b> · {match.phone}</p>}
      <button className="btn primary" disabled={busy || !match || match.role !== 'customer'} onClick={add}>{busy ? 'Adding…' : 'Make Area Partner'}</button>
      <button className="btn ghost" style={{ marginLeft: 8 }} onClick={() => { navigator.clipboard?.writeText(AREA_LINK); alert('Copied: ' + AREA_LINK) }}>Copy partner login link</button>
    </div>
  )
}

function ManagePartner({ p, user, areas, rep, db, activity, reload }) {
  const [target, setTarget] = useState(String(p.target_shops || ''))
  const [log, setLog] = useState(20)
  async function patch(x) { const e = await updateAreaPartner(p.id, x); if (e) alert(e); else reload() }
  return (
    <div style={{ marginTop: 12 }}>
      <div className="grid2">
        <label>Shop target<input type="number" min="0" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <div style={{ alignSelf: 'end' }}><button className="btn sm" onClick={() => patch({ target })}>Save target</button></div>
      </div>
      <label className="check-row"><input type="checkbox" checked={p.can_approve_shops} onChange={(e) => patch({ canApprove: e.target.checked })} />
        Can approve shops in their area (and see shop KYC documents). Off = they only recommend, you approve.</label>
      <label className="check-row"><input type="checkbox" checked={p.active} onChange={(e) => patch({ active: e.target.checked })} />
        Access on (turn off to pause this partner at once)</label>

      <h4>Areas</h4>
      {areas.length === 0 && <div className="warn">No area yet: the partner sees nothing until you add one below.</div>}
      {areas.map((a) => (
        <div key={a.id} className="row">
          <span>📍 <b>{a.name}</b> <small className="muted">{areaSummary(a)}</small></span>
          <button className="btn ghost sm" onClick={async () => { if (confirm(`Remove area ${a.name}?`)) { const e = await deleteArea(a.id); if (e) alert(e); else reload() } }}>🗑</button>
        </div>
      ))}
      <AreaEditor partnerId={p.id} areas={areas} shops={db.shops} onSaved={reload} />

      <h4>Problems in this area ({rep.problems.length})</h4>
      {rep.problems.slice(0, 10).map((x, i) => <div key={i} className="row"><span>{x.text}</span><small className="muted">{timeAgo(x.at)}</small></div>)}
      {rep.problems.length === 0 && <small className="muted">None 👍</small>}

      <h4>What {user?.name || 'the partner'} did</h4>
      {activity.length === 0 && <small className="muted">Nothing yet.</small>}
      {activity.slice(0, log).map((a) => (
        <div key={a.id} className="row"><span>{ACTION[a.action] || a.action}: {a.detail}</span><small className="muted">{timeAgo(Date.parse(a.created_at))}</small></div>
      ))}
      {activity.length > log && <button className="btn ghost sm" onClick={() => setLog(log + 50)}>Show more</button>}

      <div className="actions">
        <button className="btn danger sm" onClick={async () => {
          if (!confirm(`Remove ${user?.name} as Area Partner? Their account goes back to a normal customer account. Their areas and history are kept.`)) return
          const e = await adminSetAreaPartner(p.id, false); if (e) alert(e); else reload()
        }}>Remove partner</button>
      </div>
    </div>
  )
}

// Mark an area: search a district / mandal / city, draw a shape, or a circle.
function AreaEditor({ partnerId, areas, shops, onSaved }) {
  const [mode, setMode] = useState('search')
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [found, setFound] = useState(null) // picked search result
  const [points, setPoints] = useState([])
  const [center, setCenter] = useState(null)
  const [km, setKm] = useState('5')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  function switchMode(m) { setMode(m); setFound(null); setPoints([]); setCenter(null); setMsg('') }
  async function search() {
    if (!q.trim()) return
    setBusy(true); setMsg(''); setResults([])
    try {
      const r = await searchPlaces(q.trim())
      setResults(r)
      if (!r.length) setMsg('No boundary found. Try "<name> district", the mandal / city name, or draw the shape yourself.')
    } catch (e) { setMsg(e.message) }
    setBusy(false)
  }
  const draft = useMemo(() => {
    if (mode === 'search' && found) return { kind: 'shape', rings: found.rings, name }
    if (mode === 'draw' && points.length) return { kind: 'shape', rings: [points], open: points.length < 3 }
    if (mode === 'circle' && center && Number(km) > 0) return { kind: 'circle', center_lat: center[0], center_lng: center[1], radius_km: Number(km) }
    return null
  }, [mode, found, points, center, km, name])
  const onPick = mode === 'draw' ? (lat, lng) => setPoints((p) => [...p, [lat, lng]])
    : mode === 'circle' ? (lat, lng) => setCenter([lat, lng]) : undefined

  async function save() {
    if (!name.trim()) return alert('Give this area a name (e.g. Krishna District)')
    if (!draft || draft.open) return alert(mode === 'draw' ? 'Tap at least 3 points on the map' : mode === 'circle' ? 'Tap the center on the map' : 'Search and pick a place first')
    if (Number(km) > 300 && mode === 'circle') return alert('Max 300 km')
    setBusy(true)
    const row = draft.kind === 'circle'
      ? { partner_id: partnerId, name: name.trim(), kind: 'circle', center_lat: draft.center_lat, center_lng: draft.center_lng, radius_km: draft.radius_km }
      : { partner_id: partnerId, name: name.trim(), kind: 'shape', rings: draft.rings }
    const err = await saveArea(row)
    setBusy(false)
    if (err) return alert(err)
    setName(''); switchMode(mode); setResults([]); onSaved()
  }

  return (
    <div className="card" style={{ background: 'var(--bg)' }}>
      <b>➕ Add an area</b>
      <div className="chips">
        {[['search', '🔍 Search place'], ['draw', '✏️ Draw shape'], ['circle', '⭕ Circle']].map(([k, l]) =>
          <button key={k} className={mode === k ? 'active' : ''} onClick={() => switchMode(k)}>{l}</button>)}
      </div>
      {mode === 'search' && (
        <>
          <div className="row" style={{ gap: 6 }}>
            <input style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="District, mandal, city or village – e.g. Krishna district" />
            <button className="btn sm" disabled={busy} onClick={search}>{busy ? '…' : 'Search'}</button>
          </div>
          {results.map((r, i) => (
            <button key={i} className={'card row tap' + (found === r ? ' active' : '')} style={{ width: '100%', textAlign: 'left', margin: '6px 0' }}
              onClick={() => { setFound(r); if (!name) setName(r.name.split(',')[0]) }}>
              <span>{found === r ? '✅ ' : ''}{r.name}</span><small className="muted">{r.type}</small>
            </button>
          ))}
        </>
      )}
      {mode === 'draw' && <small className="muted">Tap the map around the area, point by point ({points.length} points). <a onClick={() => setPoints((p) => p.slice(0, -1))}>Undo</a> · <a onClick={() => setPoints([])}>Clear</a></small>}
      {mode === 'circle' && (
        <div className="row" style={{ gap: 6 }}>
          <small className="muted">{center ? '📍 Center set — tap again to move it' : 'Tap the map to set the center'}</small>
          <label style={{ margin: 0 }}>Radius km <input type="number" min="0.5" max="300" step="0.5" value={km} onChange={(e) => setKm(e.target.value)} style={{ width: 80 }} /></label>
        </div>
      )}
      {msg && <small className="error-text">{msg}</small>}
      <AreaMap areas={areas} shops={shops} draft={draft} onPick={onPick} height={360} />
      <div className="row" style={{ gap: 6 }}>
        <input style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Area name (e.g. Krishna District)" />
        <button className="btn primary" disabled={busy || !draft || draft.open} onClick={save}>Save area</button>
      </div>
      {draft && !draft.open && <small className="muted">Shops inside: {shops.filter((s) => inAnyArea([draft], s.lat, s.lng)).length}</small>}
    </div>
  )
}
