import { useState } from 'react'
import { uploadPhoto } from '../store'
import { cropPhoto } from '../crop'
import { colourCss } from '../footwear'
import { brandsFor, specsFor, NO_BRAND, QUALITY, ITEM_COLOURS, newRow, rowItems } from '../accessories'

// Brands of an accessory: tap a brand, then its price. Model, quality, colours and photo are optional.
// Tapping a brand again adds another model of it. have(name, unit): already in the shop.
// onChange gets a function of the old rows.
export default function AccessoryOptions({ item, unit, rows, have, checked, onChange }) {
  const [own, setOwn] = useState('')
  const [colour, setColour] = useState('')
  const [busy, setBusy] = useState('')
  const brands = brandsFor(item), specs = specsFor(item)
  const add = (brand) => onChange((l) => [...l, newRow(brand)])
  const put = (id, patch) => onChange((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const addOwn = () => { const b = own.replace(/[·\s]+/g, ' ').trim(); if (b.length > 1) { add(b); setOwn('') } }
  const flip = (r, c) => put(r.id, { colours: r.colours.includes(c) ? r.colours.filter((x) => x !== c) : [...r.colours, c] })
  async function photo(id, e) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    const file = raw && await cropPhoto(raw)
    if (!file) return
    setBusy(id)
    const r = await uploadPhoto(file)
    setBusy('')
    if (r.error) return alert(r.error)
    put(id, { image: r.url })
  }
  const key = (x) => `${x.name}|${x.unit}`.toLowerCase()
  const all = rows.flatMap((r) => rowItems(r, item, unit).map(key))
  return (
    <div className="shoe-opts">
      <b>🏷️ Brand <small className="muted">shop lo unna brands nokkandi · బ్రాండ్ నొక్కండి</small></b>
      <div className="chips">
        {[...brands, NO_BRAND].map((b) => <button type="button" key={b} className={rows.some((r) => r.brand === b) ? 'active' : ''} onClick={() => add(b)}>{b}</button>)}
      </div>
      <div className="pot-own">
        <input value={own} maxLength={25} placeholder="Vere brand" aria-label={`${item} other brand`} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} />
        <button type="button" className="btn sm" disabled={own.trim().length < 2} onClick={addOwn}>+ Add</button>
      </div>
      {rows.map((r, i) => {
        const items = rowItems(r, item, unit)
        const same = items.some((x) => have(x.name, x.unit) || all.filter((k) => k === key(x)).length > 1)
        const extra = r.colours.filter((c) => !ITEM_COLOURS.includes(c))
        return (
          <div className="acc-row" key={r.id}>
            <div className="acc-head">
              <label className="ear-photo" aria-label={`${r.brand} photo`}>{busy === r.id ? '⏳' : r.image ? <img src={r.image} alt="" /> : '📷'}<input type="file" accept="image/*" onChange={(e) => photo(r.id, e)} hidden /></label>
              <b>{r.brand}</b>
              <button type="button" className="size-x" aria-label={`Remove ${r.brand} ${i + 1}`} onClick={() => onChange((l) => l.filter((x) => x.id !== r.id))}>✕</button>
            </div>
            <input value={r.model} maxLength={40} placeholder="Model peru (unte)" aria-label={`${r.brand} model ${i + 1}`} onChange={(e) => put(r.id, { model: e.target.value })} />
            <div className="size-row">
              <label className={'rupee' + (checked && !(Number(r.price) > 0) ? ' miss' : '')}>₹<input type="number" min="0" inputMode="decimal" value={r.price} placeholder="Price" aria-label={`${r.brand} price ${i + 1}`} onChange={(e) => put(r.id, { price: e.target.value })} /></label>
              <label className="rupee">MRP<input type="number" min="0" inputMode="decimal" value={r.mrp} placeholder="MRP" aria-label={`${r.brand} MRP ${i + 1}`} onChange={(e) => put(r.id, { mrp: e.target.value })} /></label>
            </div>
            <small>Quality</small>
            <div className="chips">{QUALITY.map((x) => <button type="button" key={x} className={r.quality === x ? 'active' : ''} onClick={() => put(r.id, { quality: r.quality === x ? '' : x })}>{x}</button>)}</div>
            {specs && <><small>{specs[0]}</small><div className="chips scroll">{specs[1].map((x) => <button type="button" key={x} className={r.spec === x ? 'active' : ''} onClick={() => put(r.id, { spec: r.spec === x ? '' : x })}>{x}</button>)}</div></>}
            <small>Colours (unnavi anni nokkandi)</small>
            <div className="chips scroll">
              {[...ITEM_COLOURS, ...extra].map((c) => <button type="button" key={c} className={r.colours.includes(c) ? 'active' : ''} aria-pressed={r.colours.includes(c)} onClick={() => flip(r, c)}><i className="dot" style={{ background: colourCss(c) }} />{c}</button>)}
            </div>
            <div className="pot-own">
              <input value={i === rows.length - 1 ? colour : ''} disabled={i !== rows.length - 1} maxLength={20} placeholder="Vere colour" aria-label={`${r.brand} other colour ${i + 1}`} onChange={(e) => setColour(e.target.value)} />
              <button type="button" className="btn sm" disabled={i !== rows.length - 1 || !colour.trim()} onClick={() => { const c = colour.replace(/[·\s]+/g, ' ').trim(); if (!r.colours.includes(c)) flip(r, c); setColour('') }}>+ Add</button>
            </div>
            {same && <small className="error-text">Idi already undi. Vere model, quality leda colour pettandi</small>}
            <small className="muted">Customer ki: {items[0].name} · {items[0].unit}{items.length > 1 ? ` (+${items.length - 1} colours)` : ''}</small>
          </div>
        )
      })}
      {rows.length > 0 && <small className="muted">Ade brand lo inko model unte, brand malli nokkandi.</small>}
      {checked && !rows.length && <small className="error-text">Brand nokkandi (brand lekapothe “No brand”) · బ్రాండ్ ఎంచుకోండి</small>}
    </div>
  )
}
