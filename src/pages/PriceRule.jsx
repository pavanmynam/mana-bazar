import { useState } from 'react'

// One question instead of typing every price: "Do you sell at MRP, or below MRP?"
// onApply(pct) — the caller sets price = MRP minus pct % on its items.
export const priceFromRule = (mrp, pct) => {
  const m = Number(mrp)
  if (!(m > 0)) return ''
  return Math.max(1, Math.round(m * (1 - (Number(pct) || 0) / 100)))
}

export default function PriceRule({ onApply }) {
  const [pct, setPct] = useState('0')
  const [custom, setCustom] = useState('')
  const value = pct === 'custom' ? custom : pct
  return (
    <div className="price-rule">
      <b>💰 Price rule</b>
      <small className="muted">Owner ni adagandi: MRP ki ammutara, leka MRP kante takkuva ki?</small>
      <div className="price-rule-row">
        <select value={pct} onChange={(e) => setPct(e.target.value)} aria-label="Price rule">
          <option value="0">MRP ki ammutaru</option>
          <option value="2">MRP − 2%</option>
          <option value="5">MRP − 5%</option>
          <option value="10">MRP − 10%</option>
          <option value="custom">Vere % …</option>
        </select>
        {pct === 'custom' && (
          <input type="number" min="0" max="90" inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="%" style={{ width: 70 }} />
        )}
        <button type="button" className="btn sm" onClick={() => onApply(Math.min(90, Math.max(0, Number(value) || 0)))}>Apply to all</button>
      </div>
    </div>
  )
}
