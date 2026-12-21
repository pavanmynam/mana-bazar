import { useState } from 'react'
import { PHONES, ALL_PHONES, UNIVERSAL, findPhones, modelKey, tidyModel } from '../phones'

// Phone models of a cover / tempered glass: tap every model the shop has.
// models: { 'Vivo Y11 5G': price | '' } ('' = the common price below).
// have(m): that model of this item is already in the shop. mine: models the shop has for other items.
export default function ModelOptions({ name, models, price, have, mine = [], checked, onChange }) {
  const [brand, setBrand] = useState(mine.length ? 'mine' : '')
  const [q, setQ] = useState('')
  const [many, setMany] = useState(() => Object.values(models).some(Boolean))
  const picked = Object.keys(models)
  const isOn = (m) => picked.find((x) => modelKey(x) === modelKey(m))
  const flip = (m) => {
    const next = { ...models }, on = isOn(m)
    if (on) delete next[on]; else next[m] = ''
    onChange(next)
  }
  const known = [...ALL_PHONES, ...mine.filter((m) => !ALL_PHONES.some((x) => modelKey(x) === modelKey(m)))]
  const own = tidyModel(q)
  const found = findPhones(q, known)
  const exact = known.some((m) => modelKey(m) === modelKey(own)) || isOn(own) || have(own)
  const addOwn = () => { if (own.length > 1 && !exact) { flip(own); setQ('') } }
  const shown = q.trim() ? found.slice(0, 40) : brand === 'mine' ? mine : PHONES.find(([b]) => b === brand)?.[1] || []
  const free = mine.filter((m) => !have(m) && !isOn(m))
  const chip = (m, label = m) => {
    const got = have(m), on = !!isOn(m)
    return <button type="button" key={m} disabled={got} className={on ? 'active' : ''} aria-pressed={on} onClick={() => flip(m)}>{label}{got ? ' ✔' : ''}</button>
  }
  return (
    <div className="shoe-opts">
      <b>📱 Phone model <small className="muted">shop lo unna models anni nokkandi · ఫోన్ మోడల్స్ నొక్కండి</small></b>
      <div className="pot-own">
        <input value={q} maxLength={40} placeholder="Model type cheyandi: Vivo Y11, Note 13…" aria-label={`${name} phone model`} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} />
        {q && <button type="button" className="btn sm" aria-label="Clear" onClick={() => setQ('')}>✕</button>}
      </div>
      {!q.trim() && (
        <div className="chips scroll" aria-label="Brands">
          {mine.length > 0 && <button type="button" className={brand === 'mine' ? 'active' : ''} onClick={() => setBrand('mine')}>⭐ Mee shop models</button>}
          {PHONES.map(([b]) => <button type="button" key={b} className={brand === b ? 'active' : ''} onClick={() => setBrand(brand === b ? '' : b)}>{b}</button>)}
          {chip(UNIVERSAL, 'All phones (universal)')}
        </div>
      )}
      {shown.length > 0 && <div className="chips model-list">
        {!q.trim() && brand === 'mine' && free.length > 1 && <button type="button" onClick={() => onChange({ ...models, ...Object.fromEntries(free.map((m) => [m, ''])) })}>☑️ Anni ({free.length})</button>}
        {shown.map((m) => chip(m))}
      </div>}
      {own.length > 1 && !exact && <button type="button" className="btn sm" onClick={addOwn}>➕ “{own}” add cheyandi</button>}
      {picked.length > 0 ? (
        <>
          <small><b>{picked.length} models</b> · tesiveyyadaniki ✕ nokkandi</small>
          {many ? picked.map((m) => (
            <div className="size-row" key={m}>
              <span className="model-name">{m}</span>
              <label className="rupee">₹<input type="number" min="0" step="any" inputMode="decimal" value={models[m]} placeholder={String(price || 'Price')} aria-label={`${m} price`} onChange={(e) => onChange({ ...models, [m]: e.target.value })} /></label>
              <button type="button" className="size-x" aria-label={`Remove ${m}`} onClick={() => flip(m)}>✕</button>
            </div>
          )) : <div className="chips model-list">{picked.map((m) => <button type="button" key={m} className="active" aria-label={`Remove ${m}`} onClick={() => flip(m)}>{m} ✕</button>)}</div>}
          {picked.length > 1 && <label className="check-row"><input type="checkbox" checked={many} onChange={(e) => { setMany(e.target.checked); if (!e.target.checked) onChange(Object.fromEntries(picked.map((m) => [m, '']))) }} /> Konni models ki vere price undi</label>}
        </>
      ) : checked && <small className="error-text">Phone model nokkandi · ఫోన్ మోడల్ ఎంచుకోండి</small>}
    </div>
  )
}
