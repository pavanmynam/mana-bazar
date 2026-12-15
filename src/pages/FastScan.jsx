import SizeInput from './SizeInput'
import { sizeIncomplete } from '../measure'
import { useRef, useState } from 'react'
import Scanner, { lookupBarcode } from './Scanner'
import PriceRule, { priceFromRule } from './PriceRule'
import { lookupMasterBarcode, learnMaster, saveProductsBulk } from '../store'
import { sfx } from '../fx'
import { importPhoto } from '../productInfo'
import { NameSuggest, PhotoStrip } from './NameSuggest'

// Fast barcode scan: the camera stays on; every pack shown is added to a list
// with a beep (name, size, MRP and photo from the Mee Bazar barcode memory, or
// from Open Food Facts). Then one price rule, a quick check, and Save all.
// New barcodes are taught to the master list so the next shop gets them filled.
export default function FastScan({ shop, existing, onClose }) {
  const [items, setItems] = useState([])
  const [camera, setCamera] = useState(true)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState('')
  const seen = useRef(new Set()) // codes already in the list
  const inShop = new Set(existing.map((p) => p.barcode).filter(Boolean))

  const set = (code, patch) => setItems((list) => list.map((x) => (x.code === code ? { ...x, ...patch } : x)))

  async function onCode(code) {
    if (inShop.has(code)) { sfx.error(); setFlash(`Already in your shop (${code})`); return }
    sfx.add()
    if (seen.current.has(code)) {
      setItems((list) => list.map((x) => (x.code === code ? { ...x, qty: x.qty + 1 } : x)))
      setFlash('Same pack again — count +1')
      return
    }
    seen.current.add(code)
    setItems((list) => [{ code, qty: 1, name: '', unit: '', mrp: '', price: '', image: null, emoji: '📦', type: '', from: 'looking' }, ...list])
    setFlash('Added ✓')
    const m = await lookupMasterBarcode(code)
    if (m) return set(code, { name: m.name, unit: m.unit, mrp: m.mrp ?? '', price: m.mrp ?? '', image: m.image, emoji: m.emoji, type: m.type, from: 'master' })
    const off = await lookupBarcode(code)
    if (!off) return set(code, { from: 'new' })
    set(code, { name: off.name, unit: off.unit || '', from: 'web', photoBusy: !!off.image })
    if (off.image) {
      const r = await importPhoto(off.image) // copy into our storage so the master list can keep it
      set(code, { photoBusy: false, ...(r.url ? { image: r.url } : {}) })
    }
  }

  const needName = items.filter((x) => !x.name.trim()).length
  const needPrice = items.filter((x) => !(Number(x.price) > 0)).length

  async function saveAll() {
    if (!items.length) return setErr('Scan at least one pack')
    if (items.some((x) => x.from === 'looking' || x.photoBusy)) return setErr('Wait a moment — still loading names / photos')
    // Save the packs that are ready; packs without a name / price stay in the list.
    const okItem = (x) => x.name.trim() && !sizeIncomplete(x.unit) && Number(x.price) > 0 && !(Number(x.mrp) > 0 && Number(x.mrp) < Number(x.price))
    const ready = items.filter(okItem)
    const wait = items.length - ready.length
    if (!ready.length) {
      if (needName) return setErr(`Type the name for ${needName} pack${needName > 1 ? 's' : ''} (or remove them)`)
      if (needPrice) return setErr(`Type the price for ${needPrice} pack${needPrice > 1 ? 's' : ''}`)
      if (items.some((x) => sizeIncomplete(x.unit))) return setErr('Type the size number')
      return setErr('MRP cannot be less than the price')
    }
    setErr(''); setSaving(true)
    const r = await saveProductsBulk(shop.id, ready.map((x) => {
      const price = Number(x.price)
      return {
        name: x.name.trim(), unit: x.unit.trim(), emoji: x.emoji, type: x.type, barcode: x.code,
        images: x.image ? [x.image] : [], price, mrp: Number(x.mrp) >= price ? Number(x.mrp) : price,
      }
    }))
    setSaving(false)
    if (r.error) return setErr(r.error)
    // Teach new barcodes to the master list (next shop gets them filled in).
    ready.filter((x) => x.from !== 'master').forEach((x) => learnMaster(shop.category, { ...x, barcode: x.code }))
    if (wait) {
      const left = items.filter((x) => !okItem(x))
      setItems(left)
      setErr(`✅ ${r.count} saved. ❗ ${wait} pack${wait > 1 ? 's' : ''} ki name / size / price type chesi malli Save nokkandi`)
      return
    }
    alert(`✅ ${r.count} items added to the shop`)
    onClose()
  }

  if (camera) {
    return (
      <Scanner
        continuous
        title={`⚡ Fast scan · ${items.length} packs`}
        onResult={onCode}
        onClose={() => setCamera(false)}
        footer={(
          <div className="fscan-foot">
            {flash && <small className="fscan-flash">{flash}</small>}
            <div className="fscan-list">
              {items.slice(0, 4).map((x) => (
                <div key={x.code} className="fscan-row">
                  <span>{x.from === 'looking' ? '⏳' : x.emoji}</span>
                  <b>{x.name || (x.from === 'looking' ? 'Finding name…' : `New pack ${x.code}`)}</b>
                  <small>{x.qty > 1 ? `×${x.qty}` : ''}</small>
                </div>
              ))}
            </div>
            <button className="btn primary block" onClick={() => setCamera(false)}>✅ Done — check {items.length} packs</button>
          </div>
        )}
      />
    )
  }

  return (
    <div className="card form vscan">
      <div className="row"><h3>⚡ Fast scan · {items.length} packs</h3><button className="btn ghost sm" onClick={onClose}>✕</button></div>
      <button className="btn block" onClick={() => setCamera(true)}>📷 Scan more packs</button>
      {items.length > 0 && (
        <>
          <PriceRule onApply={(pct) => setItems((list) => list.map((x) => (Number(x.mrp) > 0 ? { ...x, price: priceFromRule(x.mrp, pct) } : x)))} />
          <small className="note">
            {needName ? <>⚠️ <b>{needName}</b> new pack{needName > 1 ? 's' : ''} — type the name once, next shops get it automatically. </> : null}
            Check names and prices, then save.
          </small>
        </>
      )}
      {items.map((x) => (
        <div key={x.code} className="vscan-item">
          <div className="vscan-head">
            {x.image ? <img src={x.image} alt="" className="vscan-thumb" /> : <span className="vscan-thumb emoji">{x.photoBusy ? '⏳' : x.emoji}</span>}
            <input className="vscan-name" value={x.name} onChange={(e) => set(x.code, { name: e.target.value })} placeholder="Type pack name" aria-label="Pack name" />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => { seen.current.delete(x.code); setItems((l) => l.filter((y) => y.code !== x.code)) }}>🗑️</button>
          </div>
          <div className="vscan-grid">
            <SizeInput value={x.unit} price={x.price} onChange={(unit) => set(x.code, { unit })} />
            <label>MRP ₹<input type="number" min="0" inputMode="decimal" value={x.mrp} onChange={(e) => set(x.code, { mrp: e.target.value })} /></label>
            <label className="need">Price ₹<input type="number" min="0" inputMode="decimal" value={x.price} onChange={(e) => set(x.code, { price: e.target.value })} /></label>
          </div>
          {x.from === 'new' && <NameSuggest category={shop.category} value={x.name} onPick={async (p) => {
            set(x.code, { name: p.name, unit: p.unit || x.unit, mrp: x.mrp || (p.mrp ?? ''), price: x.price || (p.mrp ?? ''), type: p.type || x.type, emoji: p.emoji || x.emoji, image: p.image || x.image, from: 'picked' })
            if (p.webImage && !x.image) { set(x.code, { photoBusy: true }); const r = await importPhoto(p.webImage); set(x.code, { photoBusy: false, ...(r.url ? { image: r.url } : {}) }) }
          }} />}
          {!x.image && !x.photoBusy && x.name.trim().length >= 3 && (x.findPhoto
            ? <PhotoStrip q={x.name} onPhoto={(u) => set(x.code, { image: u, findPhoto: false })} />
            : <button type="button" className="btn sm" onClick={() => set(x.code, { findPhoto: true })}>🔍 Find photo</button>)}
          <small className="muted">▌▌ {x.code}{x.from === 'master' ? ' · from Mee Bazar list' : x.from === 'web' ? ' · name from internet — check it' : ''}</small>
        </div>
      ))}
      {err && <small className="error-text">{err}</small>}
      <div className="actions">
        <button className="btn ghost" disabled={saving} onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={saving || !items.length} onClick={saveAll}>{saving ? 'Saving…' : `✅ Save ${items.length} items`}</button>
      </div>
    </div>
  )
}
