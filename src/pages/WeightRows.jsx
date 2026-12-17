import { useRef, useState } from 'react'
import { WEIGHTS, gramsOf, sortWeights, weightPrice } from '../weights'

// Vegetables and fruits: the weight (kg / grams) and its price, one row for each weight.
// sizes = { '500 g': '20', '1 kg': '40' }. A new weight gets its price worked out from
// the others (1 kg ₹40 → 250 g ₹10); the owner can change it.
// base = { unit, price }: the weight already in the shop / catalog, used when no row has a price.
// have(w): that weight is already in the shop. onOther: sold by piece / bunch instead.
export default function WeightRows({ name, sizes, base, checked, have, onSizes, onOther }) {
  const [own, setOwn] = useState(null) // typing a weight that is not in the list: { from, n, u }
  const exact = useRef({}) // worked-out price -> what it came from, so changing again never adds up rounding
  const picked = sortWeights(Object.keys(sizes))
  const taken = (w, cur) => w !== cur && (Object.keys(sizes).some((s) => gramsOf(s) === gramsOf(w) && s !== cur) || have(w))

  function priceFor(to, from) {
    const src = from && Number(sizes[from]) > 0 ? from : picked.find((w) => Number(sizes[w]) > 0)
    const made = src && exact.current[src]
    const ref = !src ? base : made && made.shown === String(sizes[src]) ? made : { unit: src, price: sizes[src] }
    const shown = ref ? weightPrice(ref.price, ref.unit, to) : ''
    if (shown) exact.current[to] = { unit: ref.unit, price: ref.price, shown }
    return shown
  }
  function pick(from, to) {
    if (to === 'own') { setOwn({ from, n: '', u: 'g' }); return }
    if (to === 'other') { onOther(); return }
    if (to && taken(to, from)) return
    const next = { ...sizes }
    const p = to ? priceFor(to, from) : ''
    if (from) delete next[from]
    if (to) next[to] = p
    onSizes(next)
  }
  const ownText = own && Number(own.n) > 0 ? `${Number(own.n)} ${own.u}` : ''
  const ownOk = ownText && gramsOf(ownText) <= 100000 && !taken(ownText, own.from)
  function addOwn() {
    if (!ownOk) return
    pick(own.from, ownText)
    setOwn(null)
  }
  const options = (cur) => sortWeights(new Set([...WEIGHTS, ...(cur ? [cur] : [])])).map((w) => {
    const used = taken(w, cur)
    return <option key={w} value={w} disabled={used}>{w}{used ? ' ✔' : ''}</option>
  })
  const more = <><option value="own">Vere kg / grams…</option>{onOther && <option value="other">Piece / Bunch…</option>}</>
  return (
    <div className="size-rows weight-rows">
      {picked.map((w) => (
        <div className="size-row" key={w}>
          <select value={w} aria-label={`${name} weight`} onChange={(e) => pick(w, e.target.value)}>{options(w)}{more}</select>
          <label className={'rupee' + (checked && !(Number(sizes[w]) > 0) ? ' miss' : '')}>₹<input type="number" min="0" step="any" inputMode="decimal" value={sizes[w]} placeholder="Price" aria-label={`${name} ${w} price`} onChange={(e) => onSizes({ ...sizes, [w]: e.target.value })} /></label>
          <button type="button" className="size-x" aria-label={`Remove ${w}`} onClick={() => pick(w, '')}>✕</button>
        </div>
      ))}
      {own ? (
        <div className="size-row">
          <input type="number" min="0" step="any" inputMode="decimal" autoFocus value={own.n} placeholder="e.g. 400" aria-label={`${name} other weight`}
            onChange={(e) => setOwn({ ...own, n: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} />
          <select value={own.u} aria-label="Kg or grams" onChange={(e) => setOwn({ ...own, u: e.target.value })}><option value="g">Grams</option><option value="kg">Kg</option></select>
          <button type="button" className="btn sm" disabled={!ownOk} onClick={addOwn}>OK</button>
          <button type="button" className="size-x" aria-label="Cancel" onClick={() => setOwn(null)}>✕</button>
        </div>
      ) : (
        <select className={'size-more' + (checked && !picked.length ? ' miss' : '')} value="" aria-label={`${name} add another weight`} onChange={(e) => pick('', e.target.value)}>
          <option value="">+ Kg / Grams</option>{options('')}{more}
        </select>
      )}
    </div>
  )
}
