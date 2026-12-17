import { useState } from 'react'
import { createPortal } from 'react-dom'
import Scanner from './Scanner'
import { upiQrImage } from '../store'
import { isUpiId, parseUpiQr, shopQr, readQrPhoto, upiPayLink } from '../upi'

// The shop's payment QR: scan the sticker, upload its photo, or type the UPI ID.
// Used by the shop owner, the BDM and the admin. Money goes to this ID, so a new
// one is shown first and saved only after a tap.
// onSave({ upiId, upiQr }) returns an error text, or nothing when saved.
export default function UpiQr({ shopName, upiId = '', upiQr = '', onSave }) {
  const [scan, setScan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [typed, setTyped] = useState(null) // text being typed, null = box closed
  const [next, setNext] = useState(null) // { upiId, name, raw } waiting for Save
  const own = shopQr(upiId, upiQr)

  function take(text) {
    setScan(false); setErr(''); setTyped(null)
    const q = parseUpiQr(text)
    if (!q) { setNext(null); setErr(text ? 'Idi UPI payment QR kaadu. Shop GPay / PhonePe / Paytm QR ni scan cheyandi.' : 'Photo lo QR kanipinchaledu. QR daggara nunchi, clear ga photo teesi malli upload cheyandi.'); return }
    if (Number(q.am) > 0) { setNext(null); setErr('Ee QR okka bill amount kosam matrame. Shop counter meeda unna QR sticker ni upload cheyandi.'); return }
    setNext(q)
  }
  async function photo(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setErr(''); setBusy(true)
    const text = await readQrPhoto(file)
    setBusy(false)
    take(text)
  }
  function takeTyped() {
    const id = typed.trim()
    if (!isUpiId(id)) { setErr('UPI ID lo @ undali — example: 9876543210@ybl'); return }
    setErr(''); setTyped(null); setNext({ upiId: id, name: '', raw: '' })
  }
  async function save() {
    setBusy(true); setErr('')
    const e = await onSave({ upiId: next.upiId, upiQr: next.raw || null })
    setBusy(false)
    if (e) { setErr(String(e)); return }
    setNext(null)
  }
  const img = (id, q) => upiQrImage(q?.raw || upiPayLink({ upiId: id, payeeName: shopName || 'Shop', amount: 1, orderId: 'test' }), 300)

  return (
    <div className="upi-qr">
      <b>💳 Shop payment QR <small className="muted">· షాప్ పేమెంట్ QR</small></b>
      {next ? (
        <div className="upi-qr-new">
          {next.raw && <img src={img(next.upiId, next)} alt="New payment QR" width={150} height={150} />}
          {next.name && <span>Name: <b>{next.name}</b></span>}
          <span>UPI ID: <b>{next.upiId}</b></span>
          <small>Ee peru / ID shop owner dena? Customers dabbulu ee account ke velthayi · డబ్బు ఈ అకౌంట్‌కే వెళ్తుంది</small>
          <div className="actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setNext(null)}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : '✅ Correct — Save'}</button>
          </div>
        </div>
      ) : upiId ? (
        <div className="upi-qr-now">
          {own && <img src={img(upiId, own)} alt="Shop payment QR" width={96} height={96} />}
          <span>{own?.name && <b>{own.name}</b>}<small>{upiId}</small>
            {!isUpiId(upiId) ? <small className="error-text">❌ Ee UPI ID tappu (@ ledu) — payment velladu. QR update cheyandi.</small>
              : own ? <small className="muted">✅ QR saved</small> : <small className="muted">⚠️ QR inka pettaledu — scan / upload cheyandi</small>}</span>
        </div>
      ) : <small className="muted">Inka QR pettaledu. Shop QR sticker ni scan cheyandi leda photo upload cheyandi.</small>}
      {!next && (
        <div className="upi-qr-btns">
          <button type="button" className="btn sm" disabled={busy} onClick={() => { setErr(''); setScan(true) }}>📷 {upiId ? 'Scan new QR' : 'Scan QR'}</button>
          <label className="btn sm">{busy ? '⏳ Reading…' : `🖼️ ${upiId ? 'Upload new QR' : 'Upload QR photo'}`}<input type="file" accept="image/*" hidden disabled={busy} onChange={photo} /></label>
          <button type="button" className="btn sm" disabled={busy} onClick={() => { setErr(''); setTyped(typed === null ? upiId || '' : null) }}>⌨️ Type ID</button>
        </div>
      )}
      {!next && typed !== null && (
        <span style={{ display: 'flex', gap: 6 }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="name@ybl" aria-label="UPI ID" autoCapitalize="none" autoCorrect="off" style={{ flex: 1, minWidth: 0 }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); takeTyped() } }} />
          <button type="button" className="btn sm" disabled={!typed.trim()} onClick={takeTyped}>OK</button>
        </span>
      )}
      {err && <small className="error-text">{err}</small>}
      {/* outside the page's form: the scanner has its own form */}
      {scan && createPortal(<div onSubmit={(e) => e.stopPropagation()}><Scanner title="Shop payment QR scan cheyandi" onResult={take} onClose={() => setScan(false)} /></div>, document.body)}
    </div>
  )
}

// Customer: copy the UPI ID, for when a UPI app does not open the pay link.
export function CopyUpi({ upiId }) {
  const [done, setDone] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(upiId) } catch { prompt('Copy this UPI ID', upiId); return }
    setDone(true); setTimeout(() => setDone(false), 1500)
  }
  return <button type="button" className="btn ghost sm" onClick={copy}>{done ? '✅ Copied' : '📋 Copy UPI ID'}</button>
}
