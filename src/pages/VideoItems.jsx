import { useState } from 'react'
import { scanShelfFrames, saveProductsBulk } from '../store'

// Shop owner: "Add items from a video". The owner records a slow video of the
// shelves (or picks photos). The phone cuts the video into ~12 still photos,
// sends them to the AI, and shows the list of products found. The owner
// unticks wrong ones, types prices, and saves them all at once.
const MAX_FRAMES = 12
const FRAME_PX = 1024

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function toJpeg(source, w, h) {
  const scale = Math.min(1, FRAME_PX / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale); c.height = Math.round(h * scale)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.72)
}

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

export default function VideoItems({ shop, existing, onClose }) {
  const [step, setStep] = useState('pick') // pick | reading | review | saving
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [frames, setFrames] = useState([])
  const [items, setItems] = useState([])
  const have = new Set(existing.map((p) => norm(`${p.name} ${p.unit}`)))

  async function run(getFrames) {
    setErr(''); setStep('reading'); setMsg('Cutting the video into photos…')
    let f
    try { f = await getFrames() } catch { f = [] }
    if (!f.length) { setStep('pick'); return setErr('Could not read this video. Try recording again, or pick photos instead.') }
    setFrames(f)
    setMsg(`AI is finding items in ${f.length} photos… (20–40 seconds)`)
    const r = await scanShelfFrames(f.map((d) => d.split(',')[1]))
    if (r.error) { setStep('pick'); return setErr(r.error) }
    if (!r.items.length) { setStep('pick'); return setErr('No items found. Record closer to the shelf, slowly, with good light.') }
    setItems(r.items.map((it) => {
      const dup = have.has(norm(`${it.name} ${it.unit}`))
      return { ...it, on: !dup, dup, price: it.mrp ? String(it.mrp) : '' }
    }))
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
  const set = (i, patch) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const chosen = items.filter((x) => x.on)
  const missingPrice = chosen.filter((x) => !(Number(x.price) > 0)).length

  async function saveAll() {
    if (!chosen.length) return setErr('Tick at least one item')
    if (missingPrice) return setErr(`Type the price for ${missingPrice} ticked item${missingPrice > 1 ? 's' : ''} (or untick them)`)
    setErr(''); setStep('saving')
    const r = await saveProductsBulk(shop.id, chosen.map((x) => {
      const price = Number(x.price)
      return { name: x.name, unit: x.unit, emoji: x.emoji, type: x.type, price, mrp: x.mrp && x.mrp >= price ? x.mrp : price }
    }))
    if (r.error) { setStep('review'); return setErr(r.error) }
    alert(`✅ ${r.count} items added to your shop`)
    onClose()
  }

  return (
    <div className="card form vscan">
      <div className="row"><h3>📹 Add items from a video</h3><button className="btn ghost sm" onClick={onClose}>✕</button></div>

      {step === 'pick' && (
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
            AI found <b>{items.length}</b> items. Check names, untick wrong ones, and type your <b>selling price</b>.
            {items.some((x) => x.dup) && ' Items already in your shop are unticked.'}
          </small>
          {items.map((x, i) => (
            <div key={i} className={'vscan-row' + (x.on ? '' : ' off')}>
              <input type="checkbox" checked={x.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label="Add this item" />
              <span className="nm">
                <input value={x.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Item name" />
                <small>{x.emoji} {x.unit || 'size?'}{x.mrp ? ` · MRP ₹${x.mrp}` : ''}{x.dup ? ' · already in your shop' : ''}</small>
              </span>
              <input type="number" min="0" inputMode="decimal" placeholder="₹ price" value={x.price} onChange={(e) => set(i, { price: e.target.value, on: true })} aria-label="Selling price" />
            </div>
          ))}
          {err && <small className="error-text">{err}</small>}
          <div className="actions">
            <button className="btn ghost" disabled={step === 'saving'} onClick={() => { setStep('pick'); setItems([]); setFrames([]) }}>↺ Record again</button>
            <button className="btn primary" disabled={step === 'saving'} onClick={saveAll}>{step === 'saving' ? 'Saving…' : `✅ Save ${chosen.length} items`}</button>
          </div>
        </>
      )}
      {step === 'pick' && err && <small className="error-text">{err}</small>}
    </div>
  )
}
