import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

// Crop screen for every photo that is added (product, catalog, shop photo).
//   const file = await cropPhoto(fileOrUrl)   // null = cancelled
// <CropHost /> (in App) shows it. The result is already small, so uploading is quick.
const EDGE = 2400 // working size: a half-photo crop still has full detail
const OUT = 1200 // saved size
let queue = [] // [{ id, src, done }]
let nextId = 1
const subs = new Set()
const emit = () => subs.forEach((f) => f())

export function cropPhoto(src) {
  if (!src || !subs.size || (src instanceof Blob && !src.type.startsWith('image/'))) return Promise.resolve(src instanceof Blob ? src : null)
  return new Promise((resolve) => {
    const job = { id: nextId++, src, done: (out) => { queue = queue.filter((j) => j !== job); emit(); resolve(out) } }
    queue = [...queue, job]
    emit()
  })
}

function drawn(source, w, h, paint) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  paint(g, c)
  return c
}
async function open(src) {
  const blob = src instanceof Blob ? src : await fetch(src, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('photo'); return r.blob() })
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, EDGE / Math.max(bmp.width, bmp.height))
  const c = drawn(bmp, bmp.width * k, bmp.height * k, (g, x) => g.drawImage(bmp, 0, 0, x.width, x.height))
  bmp.close?.()
  return c
}
const turn = (p) => drawn(p, p.height, p.width, (g, c) => { g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(p, 0, 0) })

const FULL = { x: 0, y: 0, w: 1, h: 1 }
const MIN = 0.08
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
// The biggest square (in real pixels) around the middle of the photo.
function squareOf(p) {
  const s = Math.min(p.width, p.height)
  return { x: (1 - s / p.width) / 2, y: (1 - s / p.height) / 2, w: s / p.width, h: s / p.height }
}

export function CropHost() {
  const job = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => queue[0] || null)
  return job ? <CropScreen key={job.id} job={job} /> : null
}

function CropScreen({ job }) {
  const [pic, setPic] = useState(null)
  const [box, setBox] = useState(FULL)
  const [square, setSquare] = useState(false)
  const [busy, setBusy] = useState(false)
  const view = useRef(null)
  const area = useRef(null)
  const drag = useRef(null)

  useEffect(() => {
    let live = true
    open(job.src).then((c) => live && setPic(c)).catch(() => {
      if (!live) return
      // A photo this phone cannot draw: upload it as it is.
      if (!(job.src instanceof Blob)) alert('Photo open avvaledu. Malli try cheyandi.')
      job.done(job.src instanceof Blob ? job.src : null)
    })
    return () => { live = false }
  }, [job])
  useEffect(() => {
    if (!pic || !view.current) return
    view.current.width = pic.width; view.current.height = pic.height
    view.current.getContext('2d').drawImage(pic, 0, 0)
  }, [pic])

  const down = (grip) => (e) => {
    e.preventDefault(); e.stopPropagation()
    area.current.setPointerCapture?.(e.pointerId)
    drag.current = { id: e.pointerId, grip, x: e.clientX, y: e.clientY, box }
  }
  function move(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const r = area.current.getBoundingClientRect()
    const dx = (e.clientX - d.x) / r.width, dy = (e.clientY - d.y) / r.height
    const b = d.box
    if (d.grip === 'move') return setBox({ ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) })
    const left = d.grip.includes('l'), top = d.grip.includes('t')
    const roomW = left ? b.x + b.w : 1 - b.x, roomH = top ? b.y + b.h : 1 - b.y
    let w = clamp(b.w + (left ? -dx : dx), MIN, roomW), h = clamp(b.h + (top ? -dy : dy), MIN, roomH)
    if (square) {
      const side = Math.min(Math.max(w * pic.width, h * pic.height), roomW * pic.width, roomH * pic.height)
      w = side / pic.width; h = side / pic.height
    }
    setBox({ x: left ? b.x + b.w - w : b.x, y: top ? b.y + b.h - h : b.y, w, h })
  }
  const up = () => { drag.current = null }

  async function save() {
    setBusy(true)
    const sw = box.w * pic.width, sh = box.h * pic.height
    const k = Math.min(1, OUT / Math.max(sw, sh))
    const c = drawn(pic, sw * k, sh * k, (g, x) => g.drawImage(pic, box.x * pic.width, box.y * pic.height, sw, sh, 0, 0, x.width, x.height))
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82))
    if (!blob) { setBusy(false); return alert('Photo save avvaledu. Malli try cheyandi.') }
    const file = new File([blob], 'photo.jpg', { type: 'image/jpeg' })
    file.small = true // uploadPhoto: no second compression
    job.done(file)
  }
  const pct = (n) => `${n * 100}%`
  return (
    <div className="crop" role="dialog" aria-label="Crop photo">
      <div className="crop-top"><b>✂️ Photo crop cheyandi</b><button type="button" onClick={() => job.done(null)} aria-label="Cancel">✕</button></div>
      <div className="crop-mid">
        {!pic && <span>⏳ Photo open avutondi…</span>}
        {pic && (
          <div className="crop-area" ref={area} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ '--ratio': pic.width / pic.height }}>
            <canvas ref={view} />
            <div className="crop-box" onPointerDown={down('move')} style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}>
              {['tl', 'tr', 'bl', 'br'].map((g) => <i key={g} className={g} onPointerDown={down(g)} />)}
            </div>
          </div>
        )}
      </div>
      <small className="crop-hint">Moolalu (corners) lagi crop cheyandi · మూలలు లాగి క్రాప్ చేయండి</small>
      <div className="crop-tools">
        <button type="button" disabled={!pic} className={!square ? 'on' : ''} onClick={() => { setSquare(false); setBox(FULL) }}>🖼️ Full photo</button>
        <button type="button" disabled={!pic} className={square ? 'on' : ''} onClick={() => { setSquare(true); setBox(squareOf(pic)) }}>⬜ Square</button>
        <button type="button" disabled={!pic} onClick={() => { const p = turn(pic); setPic(p); setBox(square ? squareOf(p) : FULL) }}>🔄 Rotate</button>
      </div>
      <div className="crop-end">
        <button type="button" className="btn ghost" onClick={() => job.done(null)}>Cancel</button>
        <button type="button" className="btn primary" disabled={!pic || busy} onClick={save}>{busy ? '⏳' : '✅ Save photo'}</button>
      </div>
    </div>
  )
}
