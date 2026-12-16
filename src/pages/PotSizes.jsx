import { useState } from 'react'
import { POT_INCHES, sortInches } from '../pots'

// A plant or pot: tick the sizes (inches) the shop sells and type a price for each one.
// sizes = { 8: '50', 12: '' } — empty = one price, no inches.
// have(n): that size is already in the shop ('' = the one-price pot).
export default function PotSizes({ sizes, price, onSizes, onPrice, have, checked }) {
  const [own, setOwn] = useState('')
  const picked = sortInches(Object.keys(sizes))
  const chips = sortInches(new Set([...POT_INCHES, ...picked]))
  const toggle = (n) => {
    const next = { ...sizes }
    if (n in next) delete next[n]
    else next[n] = ''
    onSizes(next)
  }
  const ownInch = Number(own) > 0 && Number(own) <= 100 ? String(Number(own)) : ''
  function addOwn() {
    if (!ownInch) return
    if (!(ownInch in sizes) && !have(ownInch)) onSizes({ ...sizes, [ownInch]: '' })
    setOwn('')
  }
  return (
    <div className="fish-sizes">
      <small>Size (inches) — unna sizes anni nokkandi, prathi size ki vere price · ప్రతి సైజ్‌కి వేరే ధర</small>
      <div className="chips">
        <button type="button" className={picked.length ? '' : 'active'} aria-pressed={!picked.length} onClick={() => onSizes({})}>One price · ఒకటే ధర</button>
        {chips.map((n) => {
          const dup = have(n)
          return <button type="button" key={n} disabled={dup} className={n in sizes ? 'active' : ''} aria-pressed={n in sizes} onClick={() => toggle(n)}>{dup ? '✔ ' : ''}{n} inch</button>
        })}
      </div>
      <div className="pot-own">
        <input type="number" min="1" max="100" step="any" inputMode="decimal" value={own} placeholder="Vere size (inches)" aria-label="Other size in inches"
          onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} />
        <button type="button" className="btn sm" disabled={!ownInch} onClick={addOwn}>+ Add size</button>
      </div>
      <div className="vscan-grid two">
        {picked.length === 0 && (
          have('')
            ? <small className="muted">✔ The one-price item is already in your shop — pick inches to add more</small>
            : <label className={'need' + (checked && !(Number(price) > 0) ? ' miss' : '')}>Price ₹<input type="number" min="0" step="any" inputMode="decimal" value={price} onChange={(e) => onPrice(e.target.value)} /></label>
        )}
        {picked.map((n) => (
          <label key={n} className={'need' + (checked && !(Number(sizes[n]) > 0) ? ' miss' : '')}>{n} inch ₹
            <input type="number" min="0" step="any" inputMode="decimal" value={sizes[n]} placeholder="Price" onChange={(e) => onSizes({ ...sizes, [n]: e.target.value })} />
          </label>
        ))}
      </div>
    </div>
  )
}
