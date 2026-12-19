import { useState } from 'react'
import { uploadPhoto } from '../store'
import { cropPhoto } from '../crop'
import { COLOURS, SIZE_GROUPS, SIZE_RANGES, rangeOf, sortSizes, sizeText, shoeRows, nextModel } from '../footwear'

// The sizes used for the last item: a shop mostly has the same run for every shoe.
const LAST = 'mb_shoe_sizes'
const lastSizes = () => { try { const l = JSON.parse(localStorage.getItem(LAST)); return Array.isArray(l) ? l.filter((s) => typeof s === 'string') : [] } catch { return [] } }
const keepSizes = (l) => { try { if (l.length) localStorage.setItem(LAST, JSON.stringify(l)) } catch { /* private mode */ } }

// Colours (each with its own photo) and sizes of one shoe / slipper / socks item.
// Tap all that the shop has; one price for all, or another price for some sizes.
// value: see emptyShoe in footwear.js. plan: what Save will do (shoePlan). products: the shop's items.
export default function ShoeOptions({ name, value, price, onChange, plan, products }) {
  const [busy, setBusy] = useState('')
  const picked = sortSizes(Object.keys(value.sizes))
  const [group, setGroup] = useState(() => SIZE_GROUPS.find(([, , l]) => picked.some((s) => l.includes(s)))?.[0] || 'adult')
  const [colour, setColour] = useState('')
  const [size, setSize] = useState('')
  const [many, setMany] = useState(() => Object.values(value.sizes).some(Boolean))
  const [last] = useState(lastSizes)
  const colours = Object.keys(value.colours)
  // A range button picks all its sizes; tapped again, it removes them.
  const all = (l) => l.every((s) => s in value.sizes)
  const flipAll = (l) => {
    const next = { ...value.sizes }
    const off = all(l)
    for (const s of l) if (off) delete next[s]; else next[s] ??= ''
    keepSizes(sortSizes(Object.keys(next)))
    onChange({ ...value, sizes: next })
  }

  const flip = (part, k) => {
    const next = { ...value[part] }
    if (k in next) delete next[k]
    else next[k] = ''
    if (part === 'sizes') keepSizes(sortSizes(Object.keys(next)))
    onChange({ ...value, [part]: next })
  }
  const add = (part, text, clear) => {
    const k = text.trim().replace(/\s*·\s*/g, ' ').slice(0, 20)
    if (k && !(k in value[part])) flip(part, part === 'colours' ? k[0].toUpperCase() + k.slice(1) : k.replace(/^size\s+/i, ''))
    clear('')
  }
  async function photo(c, e) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    const file = raw && await cropPhoto(raw)
    if (!file) return
    setBusy(c)
    const r = await uploadPhoto(file)
    setBusy('')
    if (r.error) return alert(r.error)
    onChange((v) => ({ ...v, colours: { ...v.colours, [c]: r.url } }))
  }
  const enter = (fn) => (e) => { if (e.key === 'Enter') { e.preventDefault(); fn() } }
  const list = SIZE_GROUPS.find(([g]) => g === group)[2]
  const own = picked.filter((s) => !SIZE_GROUPS.some(([, , l]) => l.includes(s)))
  const count = shoeRows(value, price, [], () => false).length
  return (
    <div className="shoe-opts">
      <b>🎨 Colours <small className="muted">unnavi anni nokkandi · ఉన్న రంగులు అన్నీ నొక్కండి</small></b>
      <div className="chips">
        {[...COLOURS, ...colours.filter((c) => !COLOURS.some(([n]) => n === c)).map((c) => [c, '', '#ddd'])].map(([c, te, css]) => (
          <button type="button" key={c} title={te} className={c in value.colours ? 'active' : ''} aria-pressed={c in value.colours} onClick={() => flip('colours', c)}><i className="dot" style={{ background: css }} />{c}</button>
        ))}
      </div>
      <div className="pot-own">
        <input value={colour} maxLength={20} placeholder="Vere colour (e.g. Black & Red)" aria-label="Other colour" onChange={(e) => setColour(e.target.value)} onKeyDown={enter(() => add('colours', colour, setColour))} />
        <button type="button" className="btn sm" disabled={!colour.trim()} onClick={() => add('colours', colour, setColour)}>+ Add</button>
      </div>
      {colours.length > 0 && (
        <div className="shoe-photos">
          {colours.map((c) => (
            <div key={c} title={`${c} photo`}>
              {value.colours[c] ? <img src={value.colours[c]} alt={c} /> : <span className="ph">{busy === c ? '⏳' : '👟'}</span>}
              <small>{c}</small>
              <span className="ph-src">
                <label aria-label={`${c} camera`}>📷<input type="file" accept="image/*" capture="environment" onChange={(e) => photo(c, e)} hidden /></label>
                <label aria-label={`${c} gallery`}>🖼️<input type="file" accept="image/*" onChange={(e) => photo(c, e)} hidden /></label>
              </span>
            </div>
          ))}
        </div>
      )}
      <b>📏 Sizes <small className="muted">teliste nokkandi, lekapothe vadileyandi · తెలిస్తే నొక్కండి</small></b>
      <div className="chips tabs-row">
        {SIZE_GROUPS.map(([g, label]) => <button type="button" key={g} className={g === group ? 'active' : ''} onClick={() => setGroup(g)}>{label}</button>)}
      </div>
      <div className="chips ranges">
        {last.length > 1 && <button type="button" className={all(last) ? 'active' : ''} onClick={() => flipAll(last)}>↻ Last item: {sizeText(last[0])} - {sizeText(last[last.length - 1])}</button>}
        {SIZE_RANGES[group].map(([label, a, b]) => { const l = rangeOf(group, a, b); return <button type="button" key={label} className={all(l) ? 'active' : ''} onClick={() => flipAll(l)}>⚡ {label}</button> })}
      </div>
      <div className="chips">
        {[...list, ...own].map((s) => <button type="button" key={s} className={s in value.sizes ? 'active' : ''} aria-pressed={s in value.sizes} onClick={() => flip('sizes', s)}>{sizeText(s).replace('Kids ', '')}</button>)}
      </div>
      <div className="pot-own">
        <input value={size} maxLength={12} placeholder="Vere size (e.g. 42, 7.5)" aria-label="Other size" onChange={(e) => setSize(e.target.value)} onKeyDown={enter(() => add('sizes', size, setSize))} />
        <button type="button" className="btn sm" disabled={!size.trim()} onClick={() => add('sizes', size, setSize)}>+ Add</button>
      </div>
      {picked.length > 1 && (
        <label className="check-row"><input type="checkbox" checked={many} onChange={(e) => { setMany(e.target.checked); if (!e.target.checked) onChange({ ...value, sizes: Object.fromEntries(picked.map((s) => [s, ''])) }) }} /> Konni sizes ki vere price · కొన్ని సైజులకి వేరే ధర</label>
      )}
      {many && picked.length > 1 && (
        <div className="shoe-prices">
          {picked.map((s) => <label key={s}>{sizeText(s)} · ₹<input type="number" min="0" inputMode="decimal" value={value.sizes[s]} placeholder={String(price || 'Price')} onChange={(e) => onChange({ ...value, sizes: { ...value.sizes, [s]: e.target.value } })} /></label>)}
        </div>
      )}
      {plan.clash > 0 && (
        <div className={'shoe-clash' + (plan.ask ? ' ask' : '')} id="shoe-clash">
          <b>“{name.trim()}” lo {plan.clash} already mee shop lo unnayi ({plan.was.map((p) => `₹${p}`).join(', ')})</b>
          <label><input type="radio" checked={value.mode === 'new'} onChange={() => onChange({ ...value, mode: 'new' })} /> <span>🆕 <b>Vere model</b>, kotha item ga add cheyi<br /><small>వేరే మోడల్ · కొత్త ఐటెంగా యాడ్ చేయి</small></span></label>
          {value.mode === 'new' && (
            <label className="model">Model name / number<input value={value.model || ''} maxLength={30} placeholder={nextModel(name, products).model} onChange={(e) => onChange({ ...value, model: e.target.value })} />
              <small className={plan.ask === 'model' ? 'error-text' : 'muted'}>{plan.ask === 'model' ? 'Ee model kuda already undi, vere peru pettandi' : `Customer ki: ${plan.name}`}</small></label>
          )}
          <label><input type="radio" checked={value.mode === 'price'} onChange={() => onChange({ ...value, mode: 'price' })} /> <span>✏️ <b>Ade item</b>, price marchu{price ? ` (₹${price})` : ''}<br /><small>అదే ఐటెం · ధర మార్చు</small></span></label>
        </div>
      )}
      {(colours.length > 0 || picked.length > 0) && !plan.ask && (
        <small className="note">{Math.max(1, colours.length)} colour × {Math.max(1, picked.length)} size = {count}. {[plan.add.length && `${plan.add.length} kothaga add avutayi`, plan.update.length && `${plan.update.length} price marutayi`].filter(Boolean).join(', ')}. Shop lo leni size ni taruvata “Out” cheyandi.</small>
      )}
    </div>
  )
}
