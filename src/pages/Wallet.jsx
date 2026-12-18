import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  money, fetchWallets, requestRecharge, decideRecharge, addToWallet, commissionReceived, setShopCommission, saveWalletSettings, salesCommission, upiPayLink, upiQrImage,
} from '../store'
import { fmtDate } from './reports'
import { Stat, useShowMore, ShowMore } from './ui'

// Mee Bazar's commission. The customer's money goes straight to the shop; for each
// delivered order the database writes one commission line. While the wallet is OFF
// the lines are only written down. When ON they come out of the shop's balance.
const EMPTY = { entries: [], wallets: new Map(), recharges: [] }
const DAY = 86400000
const r2 = (n) => Math.round(n * 100) / 100

export function useWallet(db, shopId) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => fetchWallets(shopId).then((r) => { if (r.error) setErr(r.error); else { setErr(''); setData(r) } }), [shopId])
  const delivered = db.orders.filter((o) => o.status === 'delivered').length
  useEffect(() => { load() }, [load, delivered, db.settings.walletOn])
  const d = data || EMPTY
  const lines = useMemo(() => new Map(d.entries.filter((e) => e.orderId).map((e) => [e.orderId, e])), [d])
  // null = nobody has agreed a % with this shop yet (the common % is only an estimate).
  const agreedOf = (id) => d.wallets.get(id)?.percent ?? null
  const percentOf = (id) => d.wallets.get(id)?.percent ?? db.settings.commission
  // commission = Mee Bazar's share; charged = what the shop really pays (0 while free).
  const commissionOf = (o) => {
    const e = lines.get(o.id)
    if (e) return { commission: e.commission, charged: e.state === 'free' ? 0 : e.commission }
    return { commission: r2((o.itemTotal * percentOf(o.shopId)) / 100), charged: 0 }
  }
  return { ...d, ready: !!data, err, load, agreedOf, percentOf, commissionOf }
}

const signed = (n) => (n > 0 ? `+ ${money(n)}` : n < 0 ? `− ${money(-n)}` : money(0))
const balText = (n) => (n < 0 ? `− ${money(-n)}` : money(n))
const KIND = { recharge: 'Recharge', adjust: 'Mee Bazar entry' }
const STATE = { free: 'free, not taken', charged: 'taken from wallet', online: 'kept from online payment', received: '✅ received · Clear' }

// onReceived (admin only): mark a not-taken commission as received, or undo it.
function Lines({ entries, codeOf, nameOf, onReceived, busy }) {
  const [limit, sentinel, more] = useShowMore(15, entries.length ? entries[0].shopId : '')
  if (!entries.length) return <div className="empty">No entries yet</div>
  return (
    <>
      <div className="card tx-list">
        {entries.slice(0, limit).map((e) => (
          <div key={e.id} className="tx-row">
            <span className="tx-main">
              <b>{e.kind === 'commission' ? `#${codeOf(e.orderId)} commission` : KIND[e.kind]}{nameOf ? ` · ${nameOf(e.shopId)}` : ''}</b>
              <small className="muted">{fmtDate(e.at)}{e.kind === 'commission' ? ` · ${money(e.base)} × ${e.percent}% = ${money(e.commission)} · ${STATE[e.state]}${e.state === 'received' && e.note ? ` (${e.note})` : ''}` : e.note ? ` · ${e.note}` : ''}</small>
            </span>
            <span className="tx-amt">
              {e.amount !== 0 || e.kind !== 'commission' ? <b>{signed(e.amount)}</b> : e.state === 'received' ? <b>✅ Clear</b> : <b>{money(0)}</b>}
              {onReceived && e.commission > 0 && e.state === 'free' && <button type="button" className="btn primary sm" disabled={busy} onClick={() => onReceived(e, true)}>✅ Received</button>}
              {onReceived && e.state === 'received' && <button type="button" className="link" disabled={busy} onClick={() => onReceived(e, false)}>Undo</button>}
            </span>
          </div>
        ))}
      </div>
      <ShowMore shown={Math.min(limit, entries.length)} total={entries.length} sentinel={sentinel} more={more} />
    </>
  )
}

// ---------------------------------------------------------------- shop owner
export function OwnerWallet({ db, shop, wallet }) {
  const [open, setOpen] = useState(false)
  const [pay, setPay] = useState(false)
  const s = db.settings
  if (wallet.err) return <div className="card"><b>👛 Wallet</b><br /><small className="error-text">{wallet.err}</small></div>
  if (!wallet.ready) return null
  const balance = wallet.wallets.get(shop.id)?.balance || 0
  const pct = wallet.percentOf(shop.id)
  const freeTill = shop.createdAt + s.walletFreeDays * DAY
  const waiting = wallet.recharges.filter((r) => r.status === 'pending')
  const refused = wallet.recharges[0]?.status === 'rejected' ? wallet.recharges[0] : null
  const codeOf = (id) => db.orders.find((o) => o.id === id)?.code || '—'
  // Proof for the owner, also while the wallet is off: what Mee Bazar's share of each order is.
  // With no agreed % yet, the estimate stays with admin: the owner sees only what was really paid.
  const agreed = wallet.agreedOf(shop.id) != null
  const proof = wallet.entries.filter((e) => e.kind === 'commission' && (agreed || e.state !== 'free'))
  const shown = wallet.entries.filter((e) => e.kind !== 'commission' || proof.includes(e))
  const total = (f) => r2(proof.reduce((t, e) => t + f(e), 0))
  const received = total((e) => (e.state === 'received' ? e.commission : 0))
  return (
    <div className="card form">
      <div className="row"><b>👛 Mee Bazar Wallet</b><b className={balance < 0 ? 'error-text' : ''}>{balText(balance)}</b></div>
      {balance >= 0 && received > 0 && <div className="success">✅ Clear — mee commission {money(received)} Mee Bazar ki cherindi. Thank you!</div>}
      {!agreed ? <small className="muted">Mee shop commission inka fix avvaledu. Mee Bazar meetho matladaka ikkada kanipistundi. Appati varaku emi teesukomu.</small> : !s.walletOn ? <small className="muted">Cash / shop UPI orders ki ippudu commission teesukovatledu. Start chese mundu meeku cheptam.</small> : (
        <>
          <small className="muted">
            Commission <b>{pct}%</b> — delivered orders ki matrame, item total meeda.
            {freeTill > Date.now() ? ` ${new Date(freeTill).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} varaku FREE.` : ''}
          </small>
          {balance < 0 && (
            <small className="error-text">Baaki {money(-balance)}.{shop.pauseAt ? (shop.pauseAt <= Date.now() ? ' Kotha orders aagipoyayi, recharge cheyandi.' : ` ${fmtDate(shop.pauseAt)} lopu recharge cheyandi, lekapothe kotha orders aagutayi.`) : ''}</small>
          )}
          {waiting.map((r) => <small key={r.id} className="note">⏳ {money(r.amount)} recharge — Mee Bazar bank lo check chestondi</small>)}
          {refused && <small className="error-text">❌ {money(refused.amount)} recharge Mee Bazar bank lo kanipinchaledu. UTR number chusi malli pampandi.</small>}
          {!pay && <button type="button" className="btn primary block" onClick={() => setPay(true)}>➕ Recharge</button>}
          {pay && <Recharge db={db} shop={shop} due={Math.max(0, -balance)} onClose={() => setPay(false)} onDone={wallet.load} />}
        </>
      )}
      {proof.length > 0 && (
        <div className="card bill">
          <div><span>Delivered orders</span><span>{proof.length}</span></div>
          <div><span>Items total</span><span>{money(total((e) => e.base))}</span></div>
          <div><span>Mee Bazar commission</span><span>{money(total((e) => e.commission))}</span></div>
          <div><span>FREE (teesukoledu)</span><span>− {money(total((e) => (e.state === 'free' ? e.commission : 0)))}</span></div>
          <div className="total"><span>Teesukunna commission</span><span>{money(total((e) => (e.state === 'free' ? 0 : e.commission)))}</span></div>
        </div>
      )}
      {shown.length > 0 && (
        <button type="button" className="btn ghost sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : `🧾 Order prakaram commission proof (${shown.length})`}</button>
      )}
      {open && <Lines entries={shown} codeOf={codeOf} />}
    </div>
  )
}

function Recharge({ db, shop, due, onClose, onDone }) {
  const [amount, setAmount] = useState(String(Math.max(200, Math.ceil(due))))
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const n = Number(amount)
  const ok = n >= 10 && n <= 50000
  const upi = db.settings.companyUpiId
  const link = ok && upi ? upiPayLink({ upiId: upi, payeeName: 'Mee Bazar', amount: n, orderId: `wallet ${shop.name}`.slice(0, 40) }) : null
  async function paid() {
    setBusy(true); setErr('')
    const r = await requestRecharge(shop.id, n, ref)
    setBusy(false)
    if (r.error) return setErr(r.error)
    onDone(); onClose()
  }
  return (
    <div className="form">
      <div className="chips">{[200, 500, 1000].map((v) => <button type="button" key={v} className={n === v ? 'active' : ''} onClick={() => setAmount(String(v))}>{money(v)}</button>)}</div>
      <label>Amount ₹<input type="number" inputMode="numeric" min="10" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      {!upi && <small className="error-text">Mee Bazar UPI ID inka set cheyaledu. Help chat lo adagandi.</small>}
      {link && (
        <div className="center">
          <img src={upiQrImage(link, 300)} alt={`Mee Bazar UPI QR, ${money(n)}`} width={180} height={180} />
          <br /><small className="muted">Mee Bazar · {upi}</small>
          <a className="btn block" href={link}>📲 UPI app lo {money(n)} pay cheyandi</a>
        </div>
      )}
      <label>UTR / UPI reference number (optional)<input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} /></label>
      {err && <small className="error-text">{err}</small>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={busy || !link} onClick={paid}>{busy ? 'Sending…' : `✅ ${money(n)} pay chesanu`}</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- BDM
// Note the % the owner agreed to. The admin sees it and sets the real one.
export function SalesCommission({ shop }) {
  const [now, setNow] = useState(null)
  const [val, setVal] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { salesCommission(shop.id).then((r) => { if (r.data) setNow(r.data) }) }, [shop.id])
  const n = Number(val)
  const ok = val !== '' && n >= 0 && n <= 50
  async function save() {
    const r = await salesCommission(shop.id, n)
    if (r.error) return setMsg(r.error)
    setNow(r.data); setVal(''); setMsg(r.data.direct ? 'Saved ✓ Commission fix ayyindi' : 'Saved ✓ Admin ki vellindi')
  }
  return (
    <div className="card form">
      <b>🤝 Commission — owner entha istanannaru?</b>
      {now && <div><small className="muted">Ippudu: <b>{now.percent == null ? 'inka fix avvaledu' : `${Number(now.percent)}%`}</b>{now.asked != null ? <> · Owner annadi: <b>{Number(now.asked)}%</b> (admin confirm cheyali)</> : ''}</small></div>}
      <div className="chips">{[5, 8, 10, 12, 15].map((v) => <button type="button" key={v} className={val !== '' && n === v ? 'active' : ''} onClick={() => { setVal(String(v)); setMsg('') }}>{v}%</button>)}</div>
      <label>Vere %<input type="number" min="0" max="50" step="0.5" value={val} onChange={(e) => { setVal(e.target.value); setMsg('') }} /></label>
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <button type="button" className="btn primary block" disabled={!ok} onClick={save}>Save</button>
    </div>
  )
}

// ---------------------------------------------------------------- admin
export default function AdminWallet({ db }) {
  const w = useWallet(db)
  const [busy, setBusy] = useState(false)
  if (w.err) return <><h2 className="page-title">👛 Shop wallets</h2><div className="error">{w.err}</div></>
  if (!w.ready) return <div className="empty">Loading…</div>
  const s = db.settings
  const lines = w.entries.filter((e) => e.kind === 'commission')
  const sum = (list) => r2(list.reduce((t, e) => t + e.commission, 0))
  const shops = db.shops.filter((x) => !x.isSample && x.status === 'approved' || w.wallets.has(x.id))
  const bal = (id) => w.wallets.get(id)?.balance || 0
  const due = r2(shops.reduce((t, x) => t + Math.max(0, -bal(x.id)), 0))
  const nameOf = (id) => db.shops.find((x) => x.id === id)?.name || 'Shop'
  const codeOf = (id) => db.orders.find((o) => o.id === id)?.code || '—'
  const pending = w.recharges.filter((r) => r.status === 'pending')

  async function run(job) {
    setBusy(true)
    const r = await job()
    setBusy(false)
    if (r.error) alert(r.error)
    w.load()
  }
  const open = shops.filter((x) => w.agreedOf(x.id) == null)
  function setAll() {
    if (!confirm(`Set ${s.commission}% for all ${open.length} shops that have no % yet? Do this only after they agreed.`)) return
    run(async () => {
      for (const x of open) { const r = await setShopCommission(x.id, s.commission); if (r.error) return r }
      return {}
    })
  }
  function editPercent(x) {
    const cur = w.wallets.get(x.id)
    const v = prompt(`${x.name}: commission %\n(empty = not decided yet, nothing is taken)${cur?.asked != null ? `\nBDM noted: owner agreed ${cur.asked}%` : ''}`, cur?.asked ?? cur?.percent ?? '')
    if (v === null) return
    const n = v.trim() === '' ? null : Number(v)
    if (n !== null && !(n >= 0 && n <= 50)) return alert('Enter 0 to 50')
    run(() => setShopCommission(x.id, n))
  }
  function addMoney(x) {
    const v = prompt(`${x.name}: amount to add ₹ (cash received). Use minus to correct a mistake, e.g. -100`, '')
    if (!v) return
    const n = Number(v)
    if (!n) return alert('Enter a number')
    const note = prompt('Note (the shop owner sees this):', n > 0 ? 'Cash received' : 'Correction')
    if (note === null) return
    run(() => addToWallet(x.id, n, note))
  }
  // The shop's whole due came in one payment: one tap brings it to zero.
  function dueReceived(x) {
    const n = r2(-bal(x.id))
    if (confirm(`${money(n)} commission from ${x.name} is received?`)) run(() => addToWallet(x.id, n, 'Commission received — Clear'))
  }
  function markReceived(e, ok) {
    const what = `commission of #${codeOf(e.orderId)} from ${nameOf(e.shopId)}`
    if (!ok) return confirm(`Undo: ${money(e.commission)} ${what} was NOT received?`) && run(() => commissionReceived(e.id, false))
    const v = prompt(`${what}: how much did you receive? ₹`, String(e.commission))
    if (v === null) return
    if (!(Number(v) > 0)) return alert('Enter the amount')
    run(() => commissionReceived(e.id, true, Number(v)))
  }
  return (
    <>
      <h2 className="page-title">👛 Shop wallets</h2>
      <div className="stats">
        <Stat icon="🏦" label="Commission (all orders)" value={money(sum(lines))} tone="green" />
        <Stat icon="🎁" label="Left free" value={money(sum(lines.filter((e) => e.state === 'free')))} />
        <Stat icon="✅" label="Taken" value={money(sum(lines.filter((e) => e.state !== 'free')))} tone="green" />
        <Stat icon="⚠️" label="Shops owe us" value={money(due)} tone="orange" />
      </div>
      <WalletSwitch s={s} />
      {pending.length > 0 && <h3 className="section-title">Recharges to check ({pending.length})</h3>}
      {pending.map((r) => (
        <div key={r.id} className="card">
          <div className="row"><b>🏪 {nameOf(r.shopId)} · {money(r.amount)}</b><small className="muted">{fmtDate(r.at)}</small></div>
          <small className="muted">UTR: {r.ref || '—'} · Check that it reached {s.companyUpiId || 'Mee Bazar UPI'} first.</small>
          <div className="actions">
            <button className="btn ghost" disabled={busy} onClick={() => confirm(`${money(r.amount)} from ${nameOf(r.shopId)} did not come?`) && run(() => decideRecharge(r.id, false))}>❌ Not received</button>
            <button className="btn primary" disabled={busy} onClick={() => confirm(`${money(r.amount)} from ${nameOf(r.shopId)} is in the bank?`) && run(() => decideRecharge(r.id, true))}>✅ Received</button>
          </div>
        </div>
      ))}
      <h3 className="section-title">Shops</h3>
      {open.length > 1 && <button className="btn ghost block" disabled={busy} onClick={setAll}>All agreed? Set {s.commission}% for {open.length} shops</button>}
      {shops.map((x) => {
        const cur = w.wallets.get(x.id)
        const mine = lines.filter((e) => e.shopId === x.id)
        const got = sum(mine.filter((e) => e.state === 'received'))
        return (
          <div key={x.id} className="card">
            <div className="row"><b>{x.icon} {x.name}</b><b className={bal(x.id) < 0 ? 'error-text' : ''}>{balText(bal(x.id))}</b></div>
            <small className="muted">Commission <b>{cur?.percent == null ? 'not decided yet' : `${cur.percent}%`}</b> · {mine.length} orders · {cur?.percent == null ? `at ${s.commission}% it would be` : 'total'} {money(sum(mine))}</small>
            {cur?.asked != null && <div><small className="note">🧑‍💼 BDM: owner agreed {cur.asked}%. Tap "Set %" to confirm.</small></div>}
            {got > 0 && <div><small className="note">✅ Received by hand {money(got)}{bal(x.id) >= 0 ? ' · Clear' : ''}</small></div>}
            {x.pauseAt && <div><small className="error-text">{x.pauseAt <= Date.now() ? '⛔ New orders stopped (commission due)' : `⏰ Orders stop on ${fmtDate(x.pauseAt)} if not paid`}</small></div>}
            <div className="actions">
              {bal(x.id) < 0 && <button className="btn primary sm" disabled={busy} onClick={() => dueReceived(x)}>✅ Received {money(-bal(x.id))}</button>}
              <button className="btn ghost sm" disabled={busy} onClick={() => editPercent(x)}>✏️ Set %</button>
              <button className="btn ghost sm" disabled={busy} onClick={() => addMoney(x)}>➕ Add money</button>
            </div>
          </div>
        )
      })}
      <h3 className="section-title">All entries</h3>
      <Lines entries={w.entries} codeOf={codeOf} nameOf={nameOf} onReceived={markReceived} busy={busy} />
    </>
  )
}

function WalletSwitch({ s }) {
  const [f, setF] = useState({ walletOn: s.walletOn, walletFreeDays: s.walletFreeDays, walletDueLimit: s.walletDueLimit, walletDueDays: s.walletDueDays, walletBdmSets: s.walletBdmSets })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function save(on) {
    const next = { walletOn: on, walletFreeDays: Math.round(Number(f.walletFreeDays)), walletDueLimit: Number(f.walletDueLimit), walletDueDays: Math.round(Number(f.walletDueDays)), walletBdmSets: f.walletBdmSets }
    if (![next.walletFreeDays, next.walletDueDays].every((n) => n >= 0 && n <= 365) || !(next.walletDueLimit >= 0)) return setMsg('Check the numbers (days 0 to 365)')
    if (on && !s.walletOn && !confirm(`Start taking commission from shops?\n\nFrom now on each delivered order takes the shop's % from its wallet (shops with no % set are not charged; a new shop is free for ${next.walletFreeDays} days). Old orders are not charged. Tell the shop owners first.`)) return
    setBusy(true); setMsg('')
    const r = await saveWalletSettings(next)
    setBusy(false)
    setMsg(r.error || 'Saved ✓')
  }
  return (
    <div className="card form">
      <div className="row">
        <div><b>Taking commission: {s.walletOn ? 'ON' : 'OFF'}</b><br />
          <small className="muted">{s.walletOn ? 'Each delivered order takes commission from the shop wallet.' : 'Shops pay nothing through the wallet. Commission is only written down here, so you can see it.'} Online payments already reach Mee Bazar, so their commission is kept there in both cases.</small></div>
        <button className={'btn ' + (s.walletOn ? 'ghost' : 'primary')} disabled={busy} onClick={() => save(!s.walletOn)}>{s.walletOn ? 'Turn off' : 'Turn on'}</button>
      </div>
      <div className="grid2">
        <label>New shop free days<input type="number" min="0" value={f.walletFreeDays} onChange={set('walletFreeDays')} /></label>
        <label>Stop orders when due ₹ (0 = never)<input type="number" min="0" value={f.walletDueLimit} onChange={set('walletDueLimit')} /></label>
        <label>…or not paid for days (0 = never)<input type="number" min="0" value={f.walletDueDays} onChange={set('walletDueDays')} /></label>
      </div>
      <label className="check-row"><input type="checkbox" checked={f.walletBdmSets} onChange={(e) => setF({ ...f, walletBdmSets: e.target.checked })} /> BDM can set the shop's % (no admin confirm)</label>
      <small className="muted">The days count only while ₹100 or more is due.</small>
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <button className="btn" disabled={busy} onClick={() => save(s.walletOn)}>Save</button>
    </div>
  )
}
