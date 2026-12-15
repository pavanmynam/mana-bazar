import { useState } from 'react'
import { KINDS, PAPER, kindOf, parseMeasure, formatMeasure, changeKind } from '../measure'

// Size box used on every screen: measurement type (quantity, weight, litre,
// length, height, width, L × W × H, area, paper size…), then the number and unit.
// price: shows how the customer will read it ("100 pc = ₹50"), so a stock count
// typed here by mistake is noticed.
export default function SizeInput({ value, onChange, label = 'Size', price }) {
  const [asText, setAsText] = useState(false) // "Other" stays a text box even when the text looks like "1 kg"
  const parsed = parseMeasure(value)
  const v = asText ? { kind: 'text', text: String(value ?? '') } : parsed
  const put = (patch) => onChange(formatMeasure({ ...v, ...patch }))
  const units = kindOf(v.kind).units
  const num = (k, aria, ph) => (
    <input key={k} type="number" min="0" step="any" inputMode="decimal" value={v[k]} placeholder={ph} aria-label={`${label} ${aria}`} onChange={(e) => put({ [k]: e.target.value })} />
  )
  const many = v.kind === 'count' && Number(v.amount) > 1 && Number(price) > 0
  return (
    <div className="measure">
      <label>{label} · కొలత
        <select value={v.kind} aria-label={`${label} type`} onChange={(e) => {
          const k = e.target.value
          setAsText(k === 'text')
          if (k !== 'text') onChange(formatMeasure(changeKind(v.kind === 'text' ? parseMeasure('') : v, k)))
        }}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </label>
      <div className="size-input">
        {v.kind === 'text' && <input value={v.text} aria-label={label} placeholder="e.g. per kg, 4 x 100 g, Size 8" onChange={(e) => onChange(e.target.value)} />}
        {v.kind === 'dims' && <>{num('L', 'length', 'Length')}{num('W', 'width', 'Width')}{num('H', 'height', 'Height')}</>}
        {v.kind !== 'text' && v.kind !== 'dims' && num('amount', 'amount', '1')}
        {v.kind !== 'text' && (
          <select value={v.unit} aria-label={`${label} unit`} onChange={(e) => put({ unit: e.target.value, ...(v.empty ? { amount: '1' } : {}) })}>
            {(units.some(([u]) => u === v.unit) ? units : [[v.unit, v.unit], ...units]).map(([u, l]) => <option key={u} value={u}>{l}</option>)}
          </select>
        )}
        {v.kind === 'paper' && (
          <select value={v.paper} aria-label="Paper size" onChange={(e) => put({ paper: e.target.value })}>
            {PAPER.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </div>
      {many && <small className="measure-note">⚠️ Customer ki ila kanipistundi: <b>{v.amount} {v.unit} = ₹{price}</b>. Shop lo unna count aithe “Quantity in shop” lo pettandi.</small>}
    </div>
  )
}
