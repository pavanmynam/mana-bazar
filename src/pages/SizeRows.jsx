import { useState } from 'react'
import { POT_INCHES, sortInches } from '../pots'

// Plants and pots in the catalog: the size (inches) and its price, right beside the photo.
// sizes = { 8: '50', 12: '' } — empty = one price, no inches.
// have(n): that size is already in the shop ('' = the one without inches).
export default function SizeRows({ name, sizes, price, checked, have, onSizes, onPrice }) {
  const [other, setOther] = useState(null) // typing a size that is not in the list; { from: inch being changed, '' = new }
  const [own, setOwn] = useState('')
  const picked = sortInches(Object.keys(sizes))
  const noOne = !picked.length && have('')

  function pick(from, to) {
    if (to === 'other') { setOwn(''); setOther({ from }); return }
    if (to && (to in sizes || have(to))) return
    const next = { ...sizes }
    // the first size keeps the price already shown; a new size starts empty
    const p = from ? sizes[from] : picked.length || noOne ? '' : price
    if (from) delete next[from]
    if (to) next[to] = p
    else if (from && picked.length === 1) onPrice(p)
    onSizes(next)
  }
  const ownInch = Number(own) > 0 && Number(own) <= 300 ? String(Number(own)) : ''
  function addOwn() {
    if (!ownInch) return
    pick(other.from, ownInch)
    setOther(null)
  }
  const options = (cur) => sortInches(new Set([...POT_INCHES, ...(cur ? [cur] : [])])).map((n) => {
    const used = n !== cur && (n in sizes || have(n))
    return <option key={n} value={n} disabled={used}>{n} inch{used ? ' ✔' : ''}</option>
  })
  const bad = (p) => (checked && !(Number(p) > 0) ? ' miss' : '')
  return (
    <div className="size-rows">
      {!picked.length && (
        <div className="size-row">
          <select value="" aria-label={`${name} size in inches`} className={noOne && checked ? 'miss' : ''} onChange={(e) => pick('', e.target.value)}>
            <option value="">Inches</option>{options('')}<option value="other">Other…</option>
          </select>
          {noOne ? <small>✔ In your shop</small>
            : <label className={'rupee' + bad(price)}>₹<input type="number" min="0" step="any" inputMode="decimal" value={price} placeholder="Price" aria-label={`${name} price`} onChange={(e) => onPrice(e.target.value)} /></label>}
        </div>
      )}
      {picked.map((n) => (
        <div className="size-row" key={n}>
          <select value={n} aria-label={`${name} size in inches`} onChange={(e) => pick(n, e.target.value)}>
            {options(n)}<option value="other">Other…</option>
          </select>
          <label className={'rupee' + bad(sizes[n])}>₹<input type="number" min="0" step="any" inputMode="decimal" value={sizes[n]} placeholder="Price" aria-label={`${name} ${n} inch price`} onChange={(e) => onSizes({ ...sizes, [n]: e.target.value })} /></label>
          <button type="button" className="size-x" aria-label={`Remove ${n} inch`} onClick={() => pick(n, '')}>✕</button>
        </div>
      ))}
      {other ? (
        <div className="size-row">
          <input type="number" min="1" max="300" step="any" inputMode="decimal" autoFocus value={own} placeholder="Inches" aria-label={`${name} other size in inches`}
            onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} />
          <button type="button" className="btn sm" disabled={!ownInch} onClick={addOwn}>OK</button>
          <button type="button" className="size-x" aria-label="Cancel" onClick={() => setOther(null)}>✕</button>
        </div>
      ) : picked.length > 0 && (
        <select className="size-more" value="" aria-label={`${name} add another size`} onChange={(e) => pick('', e.target.value)}>
          <option value="">+ Inko size</option>{options('')}<option value="other">Other…</option>
        </select>
      )}
    </div>
  )
}
