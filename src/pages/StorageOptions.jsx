import { useState } from 'react'
import { colourCss } from '../footwear'
import { ITEM_COLOURS } from '../accessories'
import { storageList, storageUnit, tidyStorage } from '../phones'

// RAM / storage of a smartphone: tap each one the shop has and type its price.
// value: { '8/128': price }. have(v): already in the shop.
export default function StorageOptions({ name, value, colours = [], have, checked, onChange, onColours }) {
  const [own, setOwn] = useState('')
  const [colour, setColour] = useState('')
  const flipColour = (c) => onColours(colours.includes(c) ? colours.filter((x) => x !== c) : [...colours, c])
  const addColour = () => { const c = colour.replace(/[·\s]+/g, ' ').trim(); if (c && !colours.includes(c)) flipColour(c); setColour('') }
  const base = storageList(name), picked = Object.keys(value)
  const list = [...base, ...picked.filter((v) => !base.includes(v))]
  const flip = (v) => { const next = { ...value }; if (v in next) delete next[v]; else next[v] = ''; onChange(next) }
  const typed = tidyStorage(own)
  const add = () => { if (typed && !(typed in value) && !have(typed)) flip(typed); if (typed) setOwn('') }
  return (
    <div className="shoe-opts">
      <b>💾 RAM / Storage <small className="muted">shop lo unnavi nokki price pettandi · ధర పెట్టండి</small></b>
      <div className="chips">
        {list.map((v) => <button type="button" key={v} disabled={have(v)} className={v in value ? 'active' : ''} aria-pressed={v in value} onClick={() => flip(v)}>{storageUnit(v)}{have(v) ? ' ✔' : ''}</button>)}
      </div>
      <div className="pot-own">
        <input value={own} maxLength={12} placeholder="Vere (e.g. 8/512)" aria-label={`${name} other storage`} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="btn sm" disabled={!typed} onClick={add}>+ Add</button>
      </div>
      {picked.map((v) => (
        <div className="size-row" key={v}>
          <span className="model-name">{storageUnit(v)}</span>
          <label className={'rupee' + (checked && !(Number(value[v]) > 0) ? ' miss' : '')}>₹<input type="number" min="0" inputMode="decimal" value={value[v]} placeholder="Price" aria-label={`${name} ${storageUnit(v)} price`} onChange={(e) => onChange({ ...value, [v]: e.target.value })} /></label>
          <button type="button" className="size-x" aria-label={`Remove ${storageUnit(v)}`} onClick={() => flip(v)}>✕</button>
        </div>
      ))}
      <small>🎨 Colours (unnavi anni nokkandi, lekapothe vadileyandi)</small>
      <div className="chips scroll">
        {[...ITEM_COLOURS, ...colours.filter((c) => !ITEM_COLOURS.includes(c))].map((c) => <button type="button" key={c} className={colours.includes(c) ? 'active' : ''} aria-pressed={colours.includes(c)} onClick={() => flipColour(c)}><i className="dot" style={{ background: colourCss(c) }} />{c}</button>)}
      </div>
      <div className="pot-own">
        <input value={colour} maxLength={24} placeholder="Vere colour (e.g. Sunrise Gold)" aria-label={`${name} other colour`} onChange={(e) => setColour(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addColour() } }} />
        <button type="button" className="btn sm" disabled={!colour.trim()} onClick={addColour}>+ Add</button>
      </div>
      {checked && !picked.length && <small className="error-text">RAM / Storage nokkandi · స్టోరేజ్ ఎంచుకోండి</small>}
    </div>
  )
}
