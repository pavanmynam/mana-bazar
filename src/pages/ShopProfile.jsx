import { useEffect, useState } from 'react'
import { cropPhoto } from '../crop'
import { ShopPlace } from '../pinMap'
import { updateShop, uploadPhoto, uploadKycDoc, kycDocUrl, saveRiderKyc, CATEGORIES } from '../store'

// Which licence each department needs (shown to the owner and the admin).
export function licenceFor(category) {
  const food = ['restaurant', 'bakery', 'sweets', 'dairy', 'fruits', 'meat', 'grocery', 'supermarket']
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

// Must upload (no "No" option): owner ID (Aadhaar / PAN) and shop proof / board photo.
export function requiredDocs() {
  return ['owner_id', 'shop_proof']
}
// Ask "Do you have it? Yes / No": the department's licence and GST. No = skip.
export function optionalDocs(category) {
  return [licenceFor(category).doc, 'gst']
}
// A document the owner said they don't have ("No") is kept as { type, none: true }:
// it counts as answered (not missing), and admin sees "not available".
export const noDoc = (type) => ({ type, none: true, name: 'Not available', uploadedAt: new Date().toISOString() })
export const uploadedDocs = (docs) => (docs || []).filter((d) => !d.none)
export const docKey = (d) => d.path || `none-${d.type}`

// Document checklist. Mandatory ones (Aadhaar, shop proof) must be uploaded.
// The others ask "ఉందా? ✅ Yes / ❌ No": Yes shows the upload buttons, No greys the row out
// (saved as { type, none: true } so admin sees "not available") and they can go ahead.
export function DocChecklist({ category, docs, busyType, onUpload, onNo, onUndo, onRemove, showLinks }) {
  const list = docs || []
  const uploaded = (t) => list.filter((d) => d.type === t && !d.none)
  const saidNo = (t) => list.some((d) => d.type === t && d.none)
  const [yes, setYes] = useState({})
  const Uploaded = ({ t }) => uploaded(t).map((d) => (
    <div key={docKey(d)} className="doc-file">
      <span>✅ <small className="muted">{d.name}</small></span>
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {showLinks && <DocLink doc={d} />}
        <button type="button" className="icon-btn" onClick={() => onRemove(d)} aria-label="Remove">🗑️</button>
      </span>
    </div>
  ))
  const Pick = ({ t }) => <DocSourceButtons busy={[].concat(busyType || []).includes(t)} onPick={(e) => onUpload(e, t)} />
  const extra = list.filter((d) => !d.none && !requiredDocs(category).includes(d.type) && !optionalDocs(category).includes(d.type))
  return (
    <div className="doc-list">
      {requiredDocs(category).map((t) => (
        <div key={t} className={'doc-item' + (uploaded(t).length ? ' done' : ' must')}>
          <div className="doc-head"><b>{docLabel(t)}</b><span className="doc-tag must">తప్పనిసరి</span></div>
          <Uploaded t={t} />
          {!uploaded(t).length && <Pick t={t} />}
        </div>
      ))}
      {optionalDocs(category).map((t) => {
        const no = saidNo(t)
        const has = uploaded(t).length > 0
        return (
          <div key={t} className={'doc-item' + (no ? ' off' : has ? ' done' : '')}>
            <div className="doc-head">
              <b>{docLabel(t)} {!has && !no && 'ఉందా?'}</b>
              {!has && (no
                ? <button type="button" className="btn ghost sm" onClick={() => onUndo(t)}>మార్చు</button>
                : <span style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className={'btn sm' + (yes[t] ? ' primary' : '')} onClick={() => setYes({ ...yes, [t]: true })}>✅ Yes</button>
                    <button type="button" className="btn sm danger" onClick={() => { setYes({ ...yes, [t]: false }); onNo(t) }}>❌ No</button>
                  </span>)}
            </div>
            {no && <small className="muted">❌ లేదు — అవసరం లేదు, ముందుకు వెళ్ళండి</small>}
            <Uploaded t={t} />
            {!no && !has && yes[t] && <Pick t={t} />}
          </div>
        )
      })}
      {extra.length > 0 && (
        <div className="doc-item done">
          <div className="doc-head"><b>Other documents</b></div>
          {extra.map((d) => (
            <div key={docKey(d)} className="doc-file">
              <span>✅ {docLabel(d.type)} <small className="muted">{d.name}</small></span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {showLinks && <DocLink doc={d} />}
                <button type="button" className="icon-btn" onClick={() => onRemove(d)} aria-label="Remove">🗑️</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// One photo with a camera/gallery picker.
export function PhotoPicker({ url, onChange, label = 'Add photo', big }) {
  const [busy, setBusy] = useState(false)
  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) put(file)
  }
  // Crop first, then upload. Also for the photo that is already there (its url).
  async function put(src) {
    const file = await cropPhoto(src)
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
        {url && <button type="button" className="btn" disabled={busy} onClick={() => put(url)}>✂️ Crop</button>}
      </div>
    </div>
  )
}

// Up to `max` photos; first one is the cover.
export function MultiPhotoPicker({ images, onChange, max = 3 }) {
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState([]) // photos that did not go up (weak internet): one tap sends them again
  async function add(e) {
    const files = [...(e.target.files || [])].slice(0, max - images.length)
    e.target.value = ''
    if (!files.length) return
    const cut = []
    for (const f of files) { const c = await cropPhoto(f); if (c) cut.push(c) }
    if (!cut.length) return
    await send(cut)
  }
  async function send(files) {
    const urls = []
    setBusy(true); setLeft([])
    for (const [i, f] of files.entries()) {
      const r = await uploadPhoto(f)
      if (r.net) { setLeft(files.slice(i)); break }
      if (r.error) { alert(r.error); break }
      urls.push(r.url)
    }
    setBusy(false)
    if (urls.length) onChange([...images, ...urls].slice(0, max))
  }
  async function recrop(u) {
    const file = await cropPhoto(u)
    if (!file) return
    setBusy(true)
    const r = await uploadPhoto(file)
    setBusy(false)
    if (r.error) return alert(r.error)
    onChange(images.map((x) => (x === u ? r.url : x)))
  }
  const move = (i) => { const a = [...images]; const [x] = a.splice(i, 1); a.unshift(x); onChange(a) }
  return (
    <div className="multi-photos">
      {images.map((u, i) => (
        <div key={u} className="mp-item">
          <img src={u} alt="" onClick={() => move(i)} title="Tap to make cover photo" />
          {i === 0 && <span className="mp-cover">Cover</span>}
          <button type="button" onClick={() => onChange(images.filter((x) => x !== u))} aria-label="Remove photo">✕</button>
          <button type="button" className="mp-crop" disabled={busy} onClick={() => recrop(u)} aria-label="Crop photo">✂️</button>
        </div>
      ))}
      {left.length > 0 && images.length < max && (
        <div className="warn" role="alert" style={{ flexBasis: '100%' }}>
          📶 నెట్ సరిగా లేదు, {left.length} photo upload అవ్వలేదు.{' '}
          <button type="button" className="btn sm" onClick={() => send(left)}>🔄 మళ్ళీ పంపు (Retry)</button>{' '}
          <button type="button" className="btn ghost sm" onClick={() => setLeft([])}>✕</button>
        </div>
      )}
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
  const [busyType, setBusyType] = useState(null)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const missing = requiredDocs(shop.category).filter((t) => !docs.some((d) => d.type === t && !d.none))
  async function saveDocs(next) {
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
  }
  const sayNo = (t) => saveDocs([...docs.filter((d) => d.type !== t), noDoc(t)])
  const undoNo = (t) => saveDocs(docs.filter((d) => !(d.type === t && d.none)))
  const removeDoc = (d) => saveDocs(docs.filter((x) => x !== d))

  async function addDoc(e, type) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusyType(type)
    const r = await uploadKycDoc(file, type)
    setBusyType(null)
    if (r.error) return alert(r.error)
    await saveDocs([...docs.filter((d) => !(d.type === r.doc.type && d.none)), r.doc])
  }
  async function save(submit) {
    if (submit) {
      if (!f.photoUrl) return setMsg('Please add a shop photo')
      if ((f.description || '').trim().length < 20) return setMsg('Please write a shop description (at least 20 letters)')
      if (!f.legalName.trim()) return setMsg("Please enter the owner's name as on ID proof")
      if (missing.length) return setMsg('తప్పనిసరి: ' + missing.map(docLabel).join(', ') + ' అప్‌లోడ్ చేయండి')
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

      <ShopPlace lat={shop.lat} lng={shop.lng} address={shop.address} onChange={(p) => updateShop(shop.id, p)} />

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
      <DocChecklist category={shop.category} docs={docs} busyType={busyType} onUpload={addDoc} onNo={sayNo} onUndo={undoNo} onRemove={removeDoc} />
      {missing.length > 0 && <small className="error-text">తప్పనిసరి: {missing.map(docLabel).join(', ')}</small>}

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
  const [busyType, setBusyType] = useState(null)
  const [msg, setMsg] = useState('')
  const missing = requiredDocs(shop.category).filter((t) => !docs.some((d) => d.type === t && !d.none))
  async function saveDocs(next) {
    setDocs(next)
    await updateShop(shop.id, { kycDocs: next })
  }
  const sayNo = (t) => saveDocs([...docs.filter((d) => d.type !== t), noDoc(t)])
  const undoNo = (t) => saveDocs(docs.filter((d) => !(d.type === t && d.none)))
  const removeDoc = (d) => saveDocs(docs.filter((x) => x !== d))

  async function addDoc(e, type) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusyType(type); setMsg('')
    const r = await uploadKycDoc(file, type, shop.ownerId)
    setBusyType(null)
    if (r.error) return setMsg(r.error)
    await saveDocs([...docs.filter((d) => !(d.type === r.doc.type && d.none)), r.doc])
    setMsg(docLabel(r.doc.type) + ' uploaded ✓')
  }
  async function submit() {
    if (!legalName.trim()) return setMsg('Owner peru (ID lo unnattu) type cheyandi')
    if (missing.length) return setMsg('తప్పనిసరి: ' + missing.map(docLabel).join(', ') + ' upload cheyandi')
    await updateShop(shop.id, { legalName: legalName.trim(), kycDocs: docs, kycStatus: 'submitted' })
    setMsg('Verification ki pampamu ✓')
  }

  const status = { not_submitted: '⏳ Not sent', submitted: '🕐 Under review', verified: '✅ Verified', rejected: '❌ Rejected' }[shop.kycStatus] || ''
  return (
    <div className="card form shop-profile">
      <div className="row"><b>🪪 Shop verification documents</b><small className="muted">{status}</small></div>
      {shop.kycStatus === 'rejected' && shop.kycNote && <div className="warn">Admin note: {shop.kycNote}</div>}
      <small className="muted">Aadhaar / PAN, shop proof తప్పనిసరి. Licence, GST ఉంటే ✅ Yes, లేకపోతే ❌ No. Owner, Mee Bazar admin matrame chudagalaru.</small>
      <label>Owner name (as on ID)
        <span style={{ display: 'flex', gap: 6 }}>
          <input value={legalName} onChange={(e) => setLegalName(e.target.value)} style={{ flex: 1 }} />
          <button type="button" className="btn sm" disabled={legalName.trim() === (shop.legalName || '')} onClick={() => updateShop(shop.id, { legalName: legalName.trim() })}>Save</button>
        </span>
      </label>
      <DocChecklist category={shop.category} docs={docs} busyType={busyType} onUpload={addDoc} onNo={sayNo} onUndo={undoNo} onRemove={removeDoc} showLinks />
      {missing.length > 0 && <small className="error-text">తప్పనిసరి: {missing.map(docLabel).join(', ')}</small>}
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
