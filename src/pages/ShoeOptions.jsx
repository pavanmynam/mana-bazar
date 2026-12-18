import { useState } from 'react'
import { uploadPhoto } from '../store'
import { COLOURS, SIZE_GROUPS, sortSizes, sizeText, shoeRows } from '../footwear'

// Colours (each with its own photo) and sizes of one shoe / slipper / socks item.
// Tap all that the shop has; one price for all, or another price for some sizes.
// value: see emptyShoe in footwear.js. have(unit): this colour + size is already in the shop.
export default function ShoeOptions({ value, price, onChange, have = () => false, checked }) {
  const [busy, setBusy] = useState('')
  const picked = sortSizes(Object.keys(value.sizes))
  const [group, setGroup] = useState(() => SIZE_GROUPS.find(([, , l]) => picked.some((s) => l.includes(s)))?.[0] || 'adult')
  const [colour, setColour] = useState('')
  const [size, setSize] = useState('')
  const [many, setMany] = useState(() => Object.values(value.sizes).some(Boolean))
  const colours = Object.keys(value.colours)

  const flip = (part, k) => {
    const next = { ...value[part] }
    if (k in next) delete next[k]
    else next[k] = ''
    onChange({ ...value, [part]: next })
  }
  const add = (part, text, clear) => {
    const k = text.trim().replace(/\s*·\s*/g, ' ').slice(0, 20)
    if (k && !(k in value[part])) flip(part, part === 'colours' ? k[0].toUpperCase() + k.slice(1) : k.replace(/^size\s+/i, ''))
    clear('')
  }
  async function photo(c, e) {
    const file = e.target.files?.[0]
    e.target.value = ''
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
  const count = shoeRows(value, price, [], have).length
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
            <label key={c} title={`${c} photo`}>
              {value.colours[c] ? <img src={value.colours[c]} alt={c} /> : <span className="ph">{busy === c ? '⏳' : '📷'}</span>}
              <small>{c}</small>
              <input type="file" accept="image/*" onChange={(e) => photo(c, e)} hidden />
            </label>
          ))}
        </div>
      )}
      <b>📏 Sizes <small className="muted">unnavi anni nokkandi · ఉన్న సైజులు అన్నీ నొక్కండి</small></b>
      <div className="chips tabs-row">
        {SIZE_GROUPS.map(([g, label]) => <button type="button" key={g} className={g === group ? 'active' : ''} onClick={() => setGroup(g)}>{label}</button>)}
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
      {(colours.length > 0 || picked.length > 0) && (
        <small className={checked && !count ? 'error-text' : 'note'}>{count
          ? `${Math.max(1, colours.length)} colour × ${Math.max(1, picked.length)} size = ${count} items add avutayi. Shop lo leni size ni taruvata "Out" cheyandi.`
          : '✔ Ivi anni already mee shop lo unnayi'}</small>
      )}
    </div>
  )
}
