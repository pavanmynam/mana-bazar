import SizeInput from './SizeInput'
import { sizeIncomplete } from '../measure'
import { useState } from 'react'
import { scanShelfFrames, saveProductsBulk, uploadPhoto } from '../store'

// Shop owner: "Add items from a video". The owner records a slow video of the
// shelves (or picks photos). The phone cuts the video into ~12 still photos,
// sends them to the AI, and shows the list of products found with every
// product field filled where the AI could read it (name, size, MRP, type,
// description, offer, barcode, stock count) plus a photo cut out of the
// video. The owner checks, types prices, and saves them all at once.
const MAX_FRAMES = 12
const FRAME_PX = 1024
const FRAME_CHARS = 340_000

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function toJpeg(source, w, h) {
  const scale = Math.min(1, FRAME_PX / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale); c.height = Math.round(h * scale)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  // Keep every photo small: 12 of them must fit in one request (Vercel limit ~4.5 MB).
  let out = c.toDataURL('image/jpeg', 0.72)
  for (let q = 0.6; out.length > FRAME_CHARS && q > 0.2; q -= 0.12) out = c.toDataURL('image/jpeg', q)
  return out
}

// Cut one product out of a video frame (box = [ymin, xmin, ymax, xmax] in 0-1000).
async function cropFrame(dataUrl, box) {
  const img = new Image()
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = dataUrl })
  const W = img.naturalWidth, H = img.naturalHeight
  const pad = 0.06
  let y0 = (box[0] / 1000 - pad) * H, x0 = (box[1] / 1000 - pad) * W, y1 = (box[2] / 1000 + pad) * H, x1 = (box[3] / 1000 + pad) * W
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1)
  const w = x1 - x0, h = y1 - y0
  if (w < 24 || h < 24) return null
  const side = Math.max(w, h)
  const c = document.createElement('canvas')
  c.width = c.height = Math.min(600, Math.round(side))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  const k = c.width / side
  g.drawImage(img, x0, y0, w, h, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k)
  return c.toDataURL('image/jpeg', 0.85)
}
const dataUrlToFile = async (u, name) => new File([await (await fetch(u)).blob()], name, { type: 'image/jpeg' })

async function framesFromVideo(file, onProgress) {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
  try {
    await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = () => bad(new Error('video')) ; setTimeout(() => bad(new Error('timeout')), 20000) })
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 10
    const n = Math.max(3, Math.min(MAX_FRAMES, Math.ceil(dur / 2.5)))
    const out = []
    for (let i = 0; i < n; i++) {
      const at = Math.min(dur - 0.1, ((i + 0.5) / n) * dur)
      await new Promise((ok) => { const done = () => { v.removeEventListener('seeked', done); ok() }; v.addEventListener('seeked', done); v.currentTime = at; setTimeout(done, 3000) })
      out.push(toJpeg(v, v.videoWidth, v.videoHeight))
      onProgress?.(Math.round(((i + 1) / n) * 100))
    }
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function framesFromPhotos(files) {
  const out = []
  for (const f of [...files].slice(0, MAX_FRAMES)) {
    const url = URL.createObjectURL(f)
    try {
      const img = new Image()
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url })
      out.push(toJpeg(img, img.naturalWidth, img.naturalHeight))
    } catch { /* skip unreadable photo */ } finally { URL.revokeObjectURL(url) }
  }
  return out
}

// mode 'photos': the same AI scan, but from item / shelf photos (camera or gallery).
export default function VideoItems({ shop, existing, onClose, mode = 'video' }) {
  const photoMode = mode === 'photos'
  const [picked, setPicked] = useState([]) // photos waiting for "Find items": jpeg data urls
  const [adding, setAdding] = useState(false)
  const [step, setStep] = useState('pick') // pick | reading | review | saving
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [frames, setFrames] = useState([])
  const [items, setItems] = useState([])
  const have = new Set(existing.map((p) => norm(`${p.name} ${p.unit}`)))

  async function run(getFrames) {
    setErr(''); setStep('reading'); setMsg(photoMode ? 'Preparing photos…' : 'Cutting the video into photos…')
    let f
    try { f = await getFrames() } catch { f = [] }
    if (!f.length) { setStep('pick'); return setErr(photoMode ? 'Could not read these photos. Try again.' : 'Could not read this video. Try recording again, or pick photos instead.') }
    setFrames(f)
    setMsg(`AI is finding items in ${f.length} photos… (20–40 seconds)`)
    const r = await scanShelfFrames(f.map((d) => d.split(',')[1]))
    if (r.error) { setStep('pick'); return setErr(r.error) }
    if (!r.items.length) { setStep('pick'); return setErr(photoMode ? 'No items found. Take the photo closer, with good light.' : 'No items found. Record closer to the shelf, slowly, with good light.') }
    setMsg('Cutting product photos…')
    const codes = new Set(existing.map((p) => p.barcode).filter(Boolean))
    const list = []
    for (const it of r.items) {
      const dup = have.has(norm(`${it.name} ${it.unit}`))
      let photo = null
      if (it.frame != null && it.box && f[it.frame]) { try { photo = await cropFrame(f[it.frame], it.box) } catch { photo = null } }
      // A barcode can be used once per shop: drop repeats so saving never fails.
      const barcode = it.barcode && !codes.has(it.barcode) ? it.barcode : ''
      if (barcode) codes.add(barcode)
      list.push({
        ...it, barcode, photo, usePhoto: !!photo, on: !dup, dup,
        price: it.mrp ? String(it.mrp) : '', mrp: it.mrp ? String(it.mrp) : '',
        stockQty: it.count ? String(it.count) : '', cost: '',
      })
    }
    setItems(list)
    setStep('review')
  }

  function onVideo(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (file) run(() => framesFromVideo(file, (p) => setMsg(`Cutting the video into photos… ${p}%`)))
  }
  function onPhotos(e) {
    const files = e.target.files; e.target.value = ''
    if (files?.length) run(() => framesFromPhotos(files))
  }
  // Photos are collected first (camera gives one at a time), then scanned together.
  async function addPhotos(e) {
    const files = [...(e.target.files || [])]; e.target.value = ''
    if (!files.length) return
    setErr(''); setAdding(true)
    const room = MAX_FRAMES - picked.length
    const take = files.slice(0, room)
    const got = await framesFromPhotos(take)
    setAdding(false)
    setPicked((list) => [...list, ...got].slice(0, MAX_FRAMES))
    if (got.length < take.length) setErr(`${take.length - got.length} photo open avvaledu. Vere photo try cheyandi.`)
    else if (files.length > room) setErr(`Okesari ${MAX_FRAMES} photos varake. Ivi save chesaka migathavi pettandi.`)
  }
  const set = (i, patch) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const chosen = items.filter((x) => x.on)
  const missingPrice = chosen.filter((x) => !(Number(x.price) > 0)).length

  async function saveAll() {
    if (!chosen.length) return setErr('Tick at least one item')
    if (missingPrice) return setErr(`Type the price for ${missingPrice} ticked item${missingPrice > 1 ? 's' : ''} (or untick them)`)
    const noSize = chosen.find((x) => sizeIncomplete(x.unit))
    if (noSize) return setErr(`${noSize.name}: type the size number`)
    const badMrp = chosen.find((x) => Number(x.mrp) > 0 && Number(x.mrp) < Number(x.price))
    if (badMrp) return setErr(`${badMrp.name}: MRP cannot be less than the selling price`)
    setErr(''); setStep('saving')
    const out = []
    let n = 0
    for (const x of chosen) {
      n++
      let images = []
      if (x.usePhoto && x.photo) {
        setMsg(`Uploading photos… ${n}/${chosen.length}`)
        const up = await uploadPhoto(await dataUrlToFile(x.photo, 'item.jpg'))
        if (up.url) images = [up.url]
      }
      const price = Number(x.price)
      out.push({
        name: x.name.trim(), unit: x.unit.trim(), emoji: x.emoji, type: x.type, description: x.description,
        offer: x.offer, barcode: x.barcode, stockQty: x.stockQty, cost: x.cost, images,
        price, mrp: Number(x.mrp) >= price ? Number(x.mrp) : price,
      })
    }
    setMsg('Saving…')
    const r = await saveProductsBulk(shop.id, out)
    if (r.error) { setStep('review'); return setErr(r.error) }
    alert(`✅ ${r.count} items added to your shop`)
    onClose()
  }

  return (
    <div className="card form vscan">
      <div className="row"><h3>{photoMode ? '🖼️ Add items from photos' : '📹 Add items from a video'}</h3><button className="btn ghost sm" onClick={onClose}>✕</button></div>

      {step === 'pick' && photoMode && (
        <>
          <small className="note">
            Items leda shelf photos pettandi (max {MAX_FRAMES}). Peru, MRP <b>clear ga kanipinchali</b>.
            AI items list chestundi — meeru check chesi price type cheste chalu.
          </small>
          <div className="photo-src">
            <label className="btn">📷 Camera<input type="file" accept="image/*" capture="environment" onChange={addPhotos} disabled={adding || picked.length >= MAX_FRAMES} hidden /></label>
            <label className="btn">🖼️ Gallery<input type="file" accept="image/*" multiple onChange={addPhotos} disabled={adding || picked.length >= MAX_FRAMES} hidden /></label>
          </div>
          {picked.length > 0 && (
            <div className="multi-photos">
              {picked.map((u, i) => (
                <div key={i} className="mp-item">
                  <img src={u} alt={`Photo ${i + 1}`} />
                  <button type="button" onClick={() => setPicked((list) => list.filter((_, j) => j !== i))} aria-label="Remove photo">✕</button>
                </div>
              ))}
            </div>
          )}
          <button type="button" className="btn primary block big" disabled={adding || !picked.length} onClick={() => run(async () => picked)}>
            {adding ? '⏳ Loading photos…' : `🤖 Find items (${picked.length}/${MAX_FRAMES} photos)`}
          </button>
        </>
      )}
      {step === 'pick' && !photoMode && (
        <>
          <small className="note">
            1. Switch on the shop lights. 2. Hold the phone close to the shelf. 3. Move <b>slowly</b> from left to right (about 30 seconds).
            AI will list the items — you only type the prices.
          </small>
          <label className="btn primary block big" style={{ margin: 0 }}>
            🎥 Record shelf video
            <input type="file" accept="video/*" capture="environment" onChange={onVideo} hidden />
          </label>
          <label className="btn block" style={{ margin: 0 }}>
            🖼️ Or pick shelf photos (up to {MAX_FRAMES})
            <input type="file" accept="image/*" multiple onChange={onPhotos} hidden />
          </label>
        </>
      )}

      {step === 'reading' && <div className="center"><div className="logo-big">🤖</div><p>{msg}</p></div>}

      {(step === 'review' || step === 'saving') && (
        <>
          <div className="vscan-frames">{frames.map((f, i) => <img key={i} src={f} alt="" />)}</div>
          <small className="note">
            AI found <b>{items.length}</b> items and filled the details it could read. Check them, untick wrong ones, and type your <b>selling price</b>.
            {items.some((x) => x.dup) && ' Items already in your shop are unticked.'}
          </small>
          {items.map((x, i) => (
            <div key={i} className={'vscan-item' + (x.on ? '' : ' off')}>
              <div className="vscan-head">
                <input type="checkbox" checked={x.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label="Add this item" />
                {x.photo && x.usePhoto ? <img src={x.photo} alt="" className="vscan-thumb" /> : <span className="vscan-thumb emoji">{x.emoji}</span>}
                <input className="vscan-name" value={x.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Item name" />
              </div>
              {x.dup && <small className="muted">Already in your shop — tick only if it's a different item.</small>}
              <div className="vscan-grid">
                <SizeInput value={x.unit} price={x.price} onChange={(unit) => set(i, { unit })} />
                <label>MRP ₹<input type="number" min="0" inputMode="decimal" value={x.mrp} onChange={(e) => set(i, { mrp: e.target.value })} /></label>
                <label className="need">Price ₹<input type="number" min="0" inputMode="decimal" value={x.price} onChange={(e) => set(i, { price: e.target.value, on: true })} placeholder="Your price" /></label>
                <label>Quantity in shop<input type="number" min="0" inputMode="numeric" value={x.stockQty} onChange={(e) => set(i, { stockQty: e.target.value })} placeholder="—" /></label>
              </div>
              <details>
                <summary>More details {[x.type, x.offer && '🏷️', x.barcode && '▌▌', x.description && '📝'].filter(Boolean).join(' · ')}</summary>
                <div className="vscan-grid two">
                  <label>Type<input value={x.type} onChange={(e) => set(i, { type: e.target.value })} /></label>
                  <label>Icon<input value={x.emoji} maxLength={4} onChange={(e) => set(i, { emoji: e.target.value })} /></label>
                  <label>Offer<input value={x.offer} maxLength={40} onChange={(e) => set(i, { offer: e.target.value })} placeholder="e.g. Buy 2 get 1" /></label>
                  <label>Barcode<input value={x.barcode} inputMode="numeric" onChange={(e) => set(i, { barcode: e.target.value.replace(/\D/g, '') })} /></label>
                  <label>Cost price ₹ <small className="muted">(only you)</small><input type="number" min="0" value={x.cost} onChange={(e) => set(i, { cost: e.target.value })} /></label>
                </div>
                <label>Description<textarea rows={2} maxLength={1000} value={x.description} onChange={(e) => set(i, { description: e.target.value })} /></label>
                {x.photo && (
                  <label className="radio"><input type="checkbox" checked={x.usePhoto} onChange={(e) => set(i, { usePhoto: e.target.checked })} /> Use the photo {photoMode ? 'cut from my picture' : 'from the video'}</label>
                )}
              </details>
            </div>
          ))}
          {err && <small className="error-text">{err}</small>}
          <div className="actions">
            <button className="btn ghost" disabled={step === 'saving'} onClick={() => { setStep('pick'); setItems([]); setFrames([]); setPicked([]) }}>{photoMode ? '↺ Other photos' : '↺ Record again'}</button>
            <button className="btn primary" disabled={step === 'saving'} onClick={saveAll}>{step === 'saving' ? (msg || 'Saving…') : `✅ Save ${chosen.length} items`}</button>
          </div>
        </>
      )}
      {step === 'pick' && err && <small className="error-text">{err}</small>}
    </div>
  )
}
