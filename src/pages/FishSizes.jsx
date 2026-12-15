import { FISH_SIZES, FISH_PER } from '../fish'

// Catalog row of a live fish: sold as pair / single, and a price for each size.
// value = { per, sizes: { Small: '60', Large: '' } } — no sizes = one price for all.
export default function FishSizes({ value, price, onPer, onSizes, onPrice, have, checked }) {
  const { per, sizes } = value
  const picked = FISH_SIZES.filter(([s]) => s in sizes)
  const word = per === 'pair' ? 'pair' : 'fish'
  const toggle = (s) => {
    const next = { ...sizes }
    if (s in next) delete next[s]
    else next[s] = ''
    onSizes(next)
  }
  return (
    <div className="fish-sizes">
      <small>Sold as · ఎలా అమ్ముతారు?</small>
      <div className="chips">
        {FISH_PER.map(([id, en, te]) => <button type="button" key={id} className={per === id ? 'active' : ''} aria-pressed={per === id} onClick={() => onPer(id)}>{en} · {te}</button>)}
      </div>
      <small>Sizes — price changes with size · సైజ్‌ని బట్టి ధర</small>
      <div className="chips">
        <button type="button" className={picked.length ? '' : 'active'} aria-pressed={!picked.length} onClick={() => onSizes({})}>One price · ఒకటే ధర</button>
        {FISH_SIZES.map(([s, te]) => {
          const dup = have(s)
          return <button type="button" key={s} disabled={dup} className={s in sizes ? 'active' : ''} aria-pressed={s in sizes} onClick={() => toggle(s)}>{dup ? '✔ ' : ''}{s} · {te}</button>
        })}
      </div>
      <div className="vscan-grid two">
        {picked.length === 0 && (
          have('')
            ? <small className="muted">✔ One price is already in your shop — pick a size to add more</small>
            : <label className={'need' + (checked && !(Number(price) > 0) ? ' miss' : '')}>Price of 1 {word} ₹<input type="number" min="0" inputMode="decimal" value={price} onChange={(e) => onPrice(e.target.value)} /></label>
        )}
        {picked.map(([s]) => (
          <label key={s} className={'need' + (checked && !(Number(sizes[s]) > 0) ? ' miss' : '')}>{s} — 1 {word} ₹
            <input type="number" min="0" inputMode="decimal" value={sizes[s]} onChange={(e) => onSizes({ ...sizes, [s]: e.target.value })} />
          </label>
        ))}
      </div>
    </div>
  )
}
