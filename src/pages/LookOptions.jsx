import { looksFor, ITEM_COLOURS, lookName } from '../accessories'
import { colourCss } from '../footwear'

// Type / quality, colour and brand of a cover or glass. All optional; they go in the name.
export default function LookOptions({ item, look = {}, onChange }) {
  const chip = (k, v, dot) => <button type="button" key={v} className={look[k] === v ? 'active' : ''} onClick={() => onChange({ ...look, [k]: look[k] === v ? '' : v })}>{dot && <i className="dot" style={{ background: colourCss(v) }} />}{v}</button>
  const glass = /glass|guard|protector/i.test(item)
  return (
    <div className="shoe-opts">
      <b>✨ Quality / Type <small className="muted">unte nokkandi · రకం</small></b>
      <div className="chips scroll">{looksFor(item).map((v) => chip('type', v))}</div>
      {!glass && <div className="chips scroll" aria-label="Colour">{ITEM_COLOURS.map((v) => chip('colour', v, true))}</div>}
      <input value={look.brand || ''} maxLength={25} placeholder="Brand (unte): Spigen, Nillkin…" aria-label={`${item} brand`} onChange={(e) => onChange({ ...look, brand: e.target.value })} />
      {lookName(look, item) !== item && <small className="muted">Customer ki: <b>{lookName(look, item)}</b>. Inko rakam unte, idi save chesaka malli tick cheyandi.</small>}
    </div>
  )
}
