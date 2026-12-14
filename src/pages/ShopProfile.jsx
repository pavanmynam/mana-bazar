import { useEffect, useState } from 'react'
import { updateShop, uploadPhoto, uploadKycDoc, kycDocUrl, saveRiderKyc, CATEGORIES } from '../store'

// Which licence each department needs (shown to the owner and the admin).
export function licenceFor(category) {
  const food = ['restaurant', 'bakery', 'sweets', 'dairy', 'fruits', 'grocery', 'supermarket']
  if (category === 'medical') return { key: 'drugLicense', label: 'Drug Licence number', doc: 'drug_licence' }
  if (food.includes(category)) return { key: 'fssai', label: 'FSSAI number', doc: 'fssai' }
  return { key: 'tradeLicense', label: 'Trade Licence number (optional)', doc: 'trade_licence' }
}

export const DOC_TYPES = [
  ['owner_id', 'Owner ID proof (Aadhaar / PAN)'],
  ['shop_proof', 'Shop proof (rent agreement / electricity bill / shop board photo)'],
  ['fssai', 'FSSAI certificate'],
  ['drug_licence', 'Drug licence'],
  ['trade_licence', 'Trade licence'],
  ['gst', 'GST certificate'],
  ['other', 'Other document'],
]
// Rider documents (a selfie is kept apart as delivery_partners.selfie_path).
export const RIDER_DOCS = [
  ['driving_licence', 'Driving licence', true],
  ['rider_id', 'ID proof (Aadhaar / PAN)', true],
  ['vehicle_rc', 'Vehicle RC (optional)', false],
]
export const riderMissing = (p) => [...(p?.selfie ? [] : ['selfie']), ...RIDER_DOCS.filter(([k, , need]) => need && !(p?.kycDocs || []).some((d) => d.type === k)).map(([k]) => k)]
export const docLabel = (t) => (t === 'selfie' ? 'Selfie' : ([...DOC_TYPES, ...RIDER_DOCS].find(([k]) => k === t) || [t, t])[1])

export function requiredDocs(category) {
  return ['owner_id', 'shop_proof', ...(licenceFor(category).doc !== 'trade_licence' ? [licenceFor(category).doc] : [])]
}
// A document the owner said they don't have ("No") is kept as { type, none: true }:
// it counts as answered (not missing), and admin sees "not available".
export const noDoc = (type) => ({ type, none: true, name: 'Not available', uploadedAt: new Date().toISOString() })
export const uploadedDocs = (docs) => (docs || []).filter((d) => !d.none)
export const docKey = (d) => d.path || `none-${d.type}`

// For each required document: "Do you have it? ✅ Yes / ❌ No".
// Yes -> picks it as the document to upload next. No -> marks it "not available" so they can go ahead.
export function DocYesNo({ category, docs, docType, setDocType, onNo, onUndo }) {
  const req = requiredDocs(category)
  const has = (t) => (docs || []).some((d) => d.type === t && !d.none)
  const said = (t) => (docs || []).some((d) => d.type === t && d.none)
  const rows = req.filter((t) => !has(t))
  if (!rows.length) return null
  return (
    <div className="doc-yesno">
      {rows.map((t) => said(t) ? (
        <div key={t} className="doc-row none">
          <span>❌ {docLabel(t)} <small className="muted">· లేదు (not available)</small></span>
          <button type="button" className="btn ghost sm" onClick={() => onUndo(t)}>మార్చు</button>
        </div>
      ) : (
        <div key={t} className={'doc-row ask' + (docType === t ? ' on' : '')}>
          <span>{docLabel(t)} ఉందా?</span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={'btn sm' + (docType === t ? ' primary' : '')} onClick={() => setDocType(t)}>✅ Yes</button>
            <button type="button" className="btn sm danger" onClick={() => onNo(t)}>❌ No</button>
          </span>
        </div>
      ))}
      {rows.some((t) => !said(t)) && <small className="muted">✅ Yes నొక్కితే కింద 📷 Camera / 🖼️ Gallery తో అప్‌లోడ్ చేయండి. డాక్యుమెంట్ లేకపోతే ❌ No నొక్కి ముందుకు వెళ్ళొచ్చు.</small>}
    </div>
  )
}

// One photo with a camera/gallery picker.
export function PhotoPicker({ url, onChange, label = 'Add photo', big }) {
  const [busy, setBusy] = useState(false)
  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    const r = await uploadPhoto(file)
    setBusy(false)
    if (r.error) return alert(r.error)
    onChange(r.url)
  }
  return (
    <div className="photo-pick-wrap">
      <label className={'photo-pick' + (big ? ' big' : '') + (url ? ' has' : '')}>
        {url ? <img src={url} alt="" /> : <span>{busy ? 'Uploading…' : `📷 ${label}`}</span>}
        {url && busy && <span className="photo-busy">Uploading…</span>}
        <input type="file" accept="image/*" capture="environment" onChange={pick} hidden />
      </label>
      <div className="photo-src">
        <label className="btn">📷 Camera<input type="file" accept="image/*" capture="environment" onChange={pick} hidden /></label>
        <label className="btn">🖼️ Gallery<input type="file" accept="image/*" onChange={pick} hidden /></label>
      </div>
    </div>
  )
}

// Up to `max` photos; first one is the cover.
export function MultiPhotoPicker({ images, onChange, max = 3 }) {
  const [busy, setBusy] = useState(false)
  async function add(e) {
    const files = [...(e.target.files || [])].slice(0, max - images.length)
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    const urls = []
    for (const f of files) {
      const r = await uploadPhoto(f)
      if (r.error) { alert(r.error); break }
      urls.push(r.url)
    }
    setBusy(false)
    onChange([...images, ...urls].slice(0, max))
  }
  const move = (i) => { const a = [...images]; const [x] = a.splice(i, 1); a.unshift(x); onChange(a) }
  return (
    <div className="multi-photos">
      {images.map((u, i) => (
        <div key={u} className="mp-item">
          <img src={u} alt="" onClick={() => move(i)} title="Tap to make cover photo" />
          {i === 0 && <span className="mp-cover">Cover</span>}
          <button type="button" onClick={() => onChange(images.filter((x) => x !== u))} aria-label="Remove photo">✕</button>
        </div>
      ))}
      {images.length < max && (
        <>
          <label className="mp-add" title="Take photo with camera">
            {busy ? '…' : <>📷<small>Camera {images.length}/{max}</small></>}
            <input type="file" accept="image/*" capture="environment" onChange={add} hidden />
          </label>
          <label className="mp-add" title="Pick from gallery">
            {busy ? '…' : <>🖼️<small>Gallery</small></>}
            <input type="file" accept="image/*" multiple onChange={add} hidden />
          </label>
        </>
      )}
    </div>
  )
}

// Shop photo, description and KYC documents — used by the owner (editable)
// both while waiting for approval and later in shop settings.
export function ShopProfileEditor({ shop }) {
  const lic = licenceFor(shop.category)
  const [f, setF] = useState({
    description: shop.description, photoUrl: shop.photoUrl, legalName: shop.legalName,
    gst: shop.gst, [lic.key]: shop[lic.key] || '',
  })
  const [docs, setDocs] = useState(shop.kycDocs || [])
  const [docType, setDocType] = useState(requiredDocs(shop.category).find((t) => !docs.some((d) => d.type === t)) || 'other')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function saveDocs(next) {
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
    const nextMissing = requiredDocs(shop.category).find((t) => !next.some((d) => d.type === t))
    setDocType(nextMissing || 'other')
  }
  const sayNo = (t) => saveDocs([...docs.filter((d) => d.type !== t || !d.none), noDoc(t)])
  const undoNo = (t) => saveDocs(docs.filter((d) => !(d.type === t && d.none)))
  const missing = requiredDocs(shop.category).filter((t) => !docs.some((d) => d.type === t))

  async function addDoc(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    const r = await uploadKycDoc(file, docType)
    setBusy(false)
    if (r.error) return alert(r.error)
    await saveDocs([...docs.filter((d) => !(d.type === r.doc.type && d.none)), r.doc])
  }
  async function removeDoc(d) {
    const next = docs.filter((x) => x !== d)
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
  }
  async function save(submit) {
    if (submit) {
      if (!f.photoUrl) return setMsg('Please add a shop photo')
      if ((f.description || '').trim().length < 20) return setMsg('Please write a shop description (at least 20 letters)')
      if (!f.legalName.trim()) return setMsg("Please enter the owner's name as on ID proof")
      if (missing.length) return setMsg('Please upload or tap ❌ No for: ' + missing.map(docLabel).join(', '))
    }
    await updateShop(shop.id, { ...f, ...(submit ? { kycStatus: 'submitted' } : {}) })
    setMsg(submit ? 'Sent to Mee Bazar for verification ✓' : 'Saved ✓')
    setTimeout(() => setMsg(''), 2500)
  }

  const kycBadge = { not_submitted: ['Not submitted', 'sh-pending'], submitted: ['Under review', 'sh-pending'], verified: ['Verified ✓', 'sh-approved'], rejected: ['Rejected', 'sh-blocked'] }[shop.kycStatus] || ['', '']
  return (
    <div className="card form shop-profile">
      <div className="row"><h3>Shop profile & documents</h3><span className={'badge ' + kycBadge[1]}>{kycBadge[0]}</span></div>
      {shop.kycStatus === 'rejected' && shop.kycNote && <div className="warn">Admin note: {shop.kycNote}</div>}

      <b>Shop photo</b>
      <small className="muted">A clear photo of the shop front with the name board. Customers see this.</small>
      <PhotoPicker big url={f.photoUrl} onChange={(u) => setF({ ...f, photoUrl: u })} label="Add shop photo" />

      <label>Department<input value={(CATEGORIES.find((c) => c.id === shop.category) || {}).name || shop.category} disabled /></label>
      <label>About your shop
        <textarea rows={3} value={f.description} onChange={set('description')} maxLength={500}
          placeholder="What you sell, speciality, since when, timings. e.g. Fresh groceries, rice & dals at wholesale rates. Open 7 AM – 10 PM." />
      </label>
      <div className="grid2">
        <label>Owner name (as on ID)<input value={f.legalName} onChange={set('legalName')} /></label>
        <label>{lic.label}<input value={f[lic.key]} onChange={set(lic.key)} /></label>
        <label>GST number (optional)<input value={f.gst} onChange={set('gst')} /></label>
      </div>

      <b style={{ marginTop: 8 }}>Documents</b>
      <small className="muted">Photos or PDF. Only you and Mee Bazar admin can see these.</small>
      {uploadedDocs(docs).map((d) => (
        <div key={docKey(d)} className="doc-row">
          <span>📄 {docLabel(d.type)}<small className="muted"> · {d.name}</small></span>
          <button type="button" className="icon-btn" onClick={() => removeDoc(d)} aria-label="Remove">🗑️</button>
        </div>
      ))}
      <DocYesNo category={shop.category} docs={docs} docType={docType} setDocType={setDocType} onNo={sayNo} onUndo={undoNo} />
      {missing.length > 0 && <small className="error-text">Still needed: {missing.map(docLabel).join(', ')} (✅ Yes / ❌ No ఎంచుకోండి)</small>}
      <div className="doc-add">
        <select value={docType} onChange={(e) => setDocType(e.target.value)}>
          {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <DocSourceButtons busy={busy} onPick={addDoc} />

      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => save(false)}>Save</button>
        {shop.kycStatus !== 'verified' && <button type="button" className="btn primary" onClick={() => save(true)}>Submit for verification</button>}
      </div>
    </div>
  )
}

// Admin: open a private document in a new tab (link is valid for 10 minutes).
export function DocLink({ doc }) {
  const [busy, setBusy] = useState(false)
  if (doc?.none) return <span className="doc-none">❌ {docLabel(doc.type)}: not available</span>
  async function open() {
    setBusy(true)
    const w = window.open('', '_blank')
    const url = await kycDocUrl(doc.path)
    setBusy(false)
    if (url && w) w.location = url
    else { w?.close(); alert('Could not open this document') }
  }
  return <button type="button" className="link" onClick={open}>{busy ? 'Opening…' : `📄 ${docLabel(doc.type)}`}</button>
}

// Two ways to add a document: take a photo now, or pick a photo / PDF from the phone.
export function DocSourceButtons({ busy, onPick }) {
  if (busy) return <div className="photo-src"><span className="btn">⏳ Uploading…</span></div>
  return (
    <div className="photo-src">
      <label className="btn">📷 Camera<input type="file" accept="image/*" capture="environment" onChange={onPick} hidden /></label>
      <label className="btn">🖼️ Gallery / PDF<input type="file" accept="image/*,application/pdf" onChange={onPick} hidden /></label>
    </div>
  )
}

// BDM in the shop: upload the owner's KYC documents for verification.
// Files go into the owner's private folder, so the owner and Mee Bazar admin can open them.
export function SalesShopDocs({ shop }) {
  const [docs, setDocs] = useState(shop.kycDocs || [])
  const [legalName, setLegalName] = useState(shop.legalName || '')
  const [docType, setDocType] = useState(requiredDocs(shop.category).find((t) => !(shop.kycDocs || []).some((d) => d.type === t)) || 'other')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const missing = requiredDocs(shop.category).filter((t) => !docs.some((d) => d.type === t))
  async function saveDocs(next) {
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
    const nextMissing = requiredDocs(shop.category).find((t) => !next.some((d) => d.type === t))
    setDocType(nextMissing || 'other')
  }
  const sayNo = (t) => saveDocs([...docs.filter((d) => d.type !== t || !d.none), noDoc(t)])
  const undoNo = (t) => saveDocs(docs.filter((d) => !(d.type === t && d.none)))

  async function addDoc(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setMsg('')
    const r = await uploadKycDoc(file, docType, shop.ownerId)
    setBusy(false)
    if (r.error) return setMsg(r.error)
    await saveDocs([...docs.filter((d) => !(d.type === r.doc.type && d.none)), r.doc])
    setMsg(docLabel(r.doc.type) + ' uploaded ✓')
  }
  async function removeDoc(d) {
    const next = docs.filter((x) => x !== d)
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
  }
  async function submit() {
    if (!legalName.trim()) return setMsg('Owner peru (ID lo unnattu) type cheyandi')
    if (missing.length) return setMsg('Inka upload cheyali leda ❌ No nokkandi: ' + missing.map(docLabel).join(', '))
    await updateShop(shop.id, { legalName: legalName.trim(), kycDocs: docs, kycStatus: 'submitted' })
    setMsg('Verification ki pampamu ✓')
  }

  const status = { not_submitted: '⏳ Not sent', submitted: '🕐 Under review', verified: '✅ Verified', rejected: '❌ Rejected' }[shop.kycStatus] || ''
  return (
    <div className="card form shop-profile">
      <div className="row"><b>🪪 Shop verification documents</b><small className="muted">{status}</small></div>
      {shop.kycStatus === 'rejected' && shop.kycNote && <div className="warn">Admin note: {shop.kycNote}</div>}
      <small className="muted">Owner Aadhaar / PAN, shop proof{licenceFor(shop.category).doc !== 'trade_licence' ? ', licence' : ''} — photo teeyandi leda gallery / PDF nunchi upload cheyandi. Owner, Mee Bazar admin matrame chudagalaru.</small>
      <label>Owner name (as on ID)
        <span style={{ display: 'flex', gap: 6 }}>
          <input value={legalName} onChange={(e) => setLegalName(e.target.value)} style={{ flex: 1 }} />
          <button type="button" className="btn sm" disabled={legalName.trim() === (shop.legalName || '')} onClick={() => updateShop(shop.id, { legalName: legalName.trim() })}>Save</button>
        </span>
      </label>
      {uploadedDocs(docs).map((d) => (
        <div key={docKey(d)} className="doc-row">
          <span>📄 {docLabel(d.type)}<small className="muted"> · {d.name}</small></span>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <DocLink doc={d} />
            <button type="button" className="icon-btn" onClick={() => removeDoc(d)} aria-label="Remove">🗑️</button>
          </span>
        </div>
      ))}
      <DocYesNo category={shop.category} docs={docs} docType={docType} setDocType={setDocType} onNo={sayNo} onUndo={undoNo} />
      {missing.length > 0 && <small className="error-text">Inka kavali: {missing.map(docLabel).join(', ')} (✅ Yes / ❌ No)</small>}
      <label>Document type
        <select value={docType} onChange={(e) => setDocType(e.target.value)}>
          {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <DocSourceButtons busy={busy} onPick={addDoc} />
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      {shop.kycStatus !== 'verified' && shop.kycStatus !== 'submitted' && (
        <button type="button" className="btn primary block" onClick={submit}>📤 Send for verification</button>
      )}
    </div>
  )
}

// A private photo (selfie) loaded through a 10-minute signed link.
export function PrivatePhoto({ path, alt = '', className = 'rider-selfie' }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let live = true; if (path) kycDocUrl(path).then((u) => { if (live) setUrl(u) }); return () => { live = false } }, [path])
  if (!path) return <div className={className + ' none'}>👤</div>
  return url ? <img className={className} src={url} alt={alt} /> : <div className={className + ' none'}>⏳</div>
}

// Rider: live selfie (front camera) + driving licence + ID proof, needed before approval.
export function RiderKyc({ me }) {
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const missing = riderMissing(me)
  async function selfie(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('selfie'); setMsg('')
    const r = await uploadKycDoc(file, 'selfie')
    if (r.error) { setBusy(''); return setMsg(r.error) }
    const s2 = await saveRiderKyc({ selfie: r.doc.path })
    setBusy('')
    setMsg(s2.error || 'Selfie saved ✓')
  }
  async function addDoc(type, e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(type); setMsg('')
    const r = await uploadKycDoc(file, type)
    if (r.error) { setBusy(''); return setMsg(r.error) }
    const next = [...(me.kycDocs || []).filter((d) => d.type !== type), r.doc]
    const s2 = await saveRiderKyc({ kycDocs: next })
    setBusy('')
    setMsg(s2.error || docLabel(type) + ' saved ✓')
  }
  return (
    <div className="card form rider-kyc">
      <h3>🪪 Your identity</h3>
      <small className="muted">Mee Bazar admin approve cheyyadaniki mee selfie, documents kavali. Only you and Mee Bazar admin can see these.</small>
      <div className="rk-selfie">
        <PrivatePhoto path={me.selfie} alt="Your selfie" />
        <div>
          <b>📸 Selfie {me.selfie ? '✅' : <span className="error-text">(required)</span>}</b>
          <small className="muted">Face clear ga kanipinchali — cap / helmet / sunglasses lekunda.</small>
          <label className="btn primary">{busy === 'selfie' ? '⏳ Uploading…' : me.selfie ? '📸 Retake selfie' : '📸 Take selfie'}
            <input type="file" accept="image/*" capture="user" onChange={selfie} hidden />
          </label>
        </div>
      </div>
      {RIDER_DOCS.map(([k, label, need]) => {
        const d = (me.kycDocs || []).find((x) => x.type === k)
        return (
          <div key={k} className="rk-doc">
            <div className="row"><b>{label}</b>{d ? <DocLink doc={d} /> : need ? <small className="error-text">required</small> : <small className="muted">optional</small>}</div>
            {busy === k ? <div className="photo-src"><span className="btn">⏳ Uploading…</span></div> : (
              <div className="photo-src">
                <label className="btn">📷 Camera<input type="file" accept="image/*" capture="environment" onChange={(e) => addDoc(k, e)} hidden /></label>
                <label className="btn">🖼️ Gallery / PDF<input type="file" accept="image/*,application/pdf" onChange={(e) => addDoc(k, e)} hidden /></label>
              </div>
            )}
          </div>
        )
      })}
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      {missing.length ? <div className="warn">Inka kavali: {missing.map(docLabel).join(', ')}</div> : <div className="success">✅ All done — Mee Bazar admin verify chesi approve chestaru.</div>}
    </div>
  )
}
