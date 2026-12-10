import { parseSize, formatSize, SIZE_UNITS } from '../size'

// Size box: number + unit (g / kg / ml / L / pcs …). Sizes that are not
// "<number> <unit>" (e.g. "per kg", "4 x 100 g") stay a plain text box.
export default function SizeInput({ value, onChange, label = 'Size' }) {
  const s = parseSize(value)
  if (!s) {
    return <label>{label}<input value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="1 kg" /></label>
  }
  const units = SIZE_UNITS.includes(s.unit) ? SIZE_UNITS : [s.unit, ...SIZE_UNITS]
  return (
    <label>{label}
      <span className="size-input">
        <input type="number" min="0" step="any" inputMode="decimal" value={s.amount} aria-label={`${label} amount`}
          onChange={(e) => onChange(formatSize(e.target.value, s.unit))} />
        <select value={s.unit} aria-label={`${label} unit`} onChange={(e) => onChange(formatSize(s.amount, e.target.value))}>
          {units.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </span>
    </label>
  )
}
