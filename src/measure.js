// Measurement types for a product size. The size stays one text ("1 kg",
// "Height 3 ft", "L 24 × W 12 × H 15 inch", "1 pack · A4"), so every screen,
// the cart, orders and the search keep working as before.
const LEN = [['m', 'Meter (మీటర్)'], ['cm', 'cm'], ['ft', 'Feet (అడుగులు)'], ['inch', 'Inches (అంగుళాలు)'], ['mm', 'mm']]
export const COUNT_UNITS = [['pc', 'Piece (1)'], ['pcs', 'Pieces'], ['pair', 'Pair (జత)'], ['set', 'Set'], ['pack', 'Pack'], ['box', 'Box'], ['dozen', 'Dozen'], ['bunch', 'Bunch (కట్ట)'],
  ['bundle', 'Bundle'], ['roll', 'Roll'], ['sheets', 'Sheets'], ['bag', 'Bag'], ['bottle', 'Bottle'], ['plate', 'Plate'], ['unit', 'Unit']]
export const KINDS = [
  { id: 'count', label: '🔢 Quantity / Pieces', units: COUNT_UNITS },
  { id: 'weight', label: '⚖️ Weight — Kg / Grams', units: [['kg', 'Kg'], ['g', 'Grams'], ['mg', 'mg'], ['ton', 'Ton']] },
  { id: 'volume', label: '🥛 Litre / ml', units: [['L', 'Litre'], ['ml', 'ml']] },
  { id: 'length', label: '📏 Length — Meter / Feet / Inches', units: LEN },
  { id: 'height', label: '↕️ Height', word: 'Height', units: LEN },
  { id: 'width', label: '↔️ Width', word: 'Width', units: LEN },
  { id: 'dims', label: '📐 Length × Width × Height', units: LEN },
  { id: 'area', label: '🟩 Area — sq ft / sq m', units: [['sq ft', 'Sq feet'], ['sq m', 'Sq meter'], ['sq yd', 'Sq yard (గజం)']] },
  { id: 'paper', label: '📄 Paper size — A4, A3, Legal', units: COUNT_UNITS },
  { id: 'text', label: '✏️ Other (type it)', units: [] },
]
export const PAPER = ['A4', 'A3', 'A5', 'Legal', 'Letter', 'A2', 'A1', 'A0', 'B4', 'B5', 'Foolscap (FS)']
export const kindOf = (id) => KINDS.find((k) => k.id === id)

const NUM = '(\\d*(?:\\.\\d*)?)'
const ALIAS = { l: 'L', ltr: 'L', litre: 'L', litres: 'L', liter: 'L', kgs: 'kg', gm: 'g', gms: 'g', gram: 'g', grams: 'g', meter: 'm', meters: 'm', metre: 'm', feet: 'ft', foot: 'ft', inches: 'inch', in: 'inch', sqft: 'sq ft' }
const unitOf = (u) => { const k = u.trim().toLowerCase(); return ALIAS[k] || (KINDS.some((x) => x.units.some(([i]) => i.toLowerCase() === k)) ? k : u.trim()) }
const paperOf = (t) => PAPER.find((p) => p.toLowerCase() === t.trim().toLowerCase())

// "Height 3 ft" -> { kind: 'height', amount: '3', unit: 'ft' }. Numbers may be empty while typing.
export function parseMeasure(text) {
  const s = String(text ?? '').trim()
  if (!s) return { kind: 'count', amount: '', unit: 'pc', empty: true }
  let m = s.match(new RegExp(`^${NUM}\\s*([A-Za-z]+) · (.+)$`))
  if (m && paperOf(m[3])) return { kind: 'paper', amount: m[1], unit: unitOf(m[2]), paper: paperOf(m[3]) }
  if (paperOf(s)) return { kind: 'paper', amount: '1', unit: 'pc', paper: paperOf(s) }
  m = s.match(new RegExp(`^(Height|Width)\\s+${NUM}\\s*([A-Za-z]+)$`, 'i'))
  if (m) return { kind: m[1].toLowerCase(), amount: m[2], unit: unitOf(m[3]) }
  m = s.match(/^((?:[LWH] \d*(?:\.\d*)?(?: × )?)+) ?(m|cm|ft|inch|mm)$/)
  if (m) {
    const d = { L: '', W: '', H: '' }
    for (const [, k, v] of m[1].matchAll(/([LWH]) (\d*(?:\.\d*)?)/g)) d[k] = v
    return { kind: 'dims', ...d, unit: m[2] }
  }
  m = s.match(new RegExp(`^${NUM}\\s*([A-Za-z]+(?: (?:ft|m|yd))?)$`))
  if (m) {
    const unit = unitOf(m[2])
    // a bare word is a unit only when we know it ("kg" while typing), else text ("queen")
    if (!m[1] && !KINDS.some((x) => x.units.some(([i]) => i === unit))) return { kind: 'text', text: s }
    const k = KINDS.find((x) => ['weight', 'volume', 'length', 'area'].includes(x.id) && x.units.some(([i]) => i === unit))
    return { kind: k?.id || 'count', amount: m[1], unit }
  }
  return { kind: 'text', text: s }
}

export function formatMeasure(v) {
  if (v.kind === 'text') return v.text ?? ''
  if (v.kind === 'paper') return `${v.amount} ${v.unit} · ${v.paper}`.trim()
  if (v.kind === 'dims') {
    const d = ['L', 'W', 'H'].filter((k) => v[k]).map((k) => `${k} ${v[k]}`)
    return `${d.length ? d.join(' × ') : 'L'} ${v.unit}`.replace(/^L (m|cm|ft|inch|mm)$/, 'L  $1')
  }
  const word = kindOf(v.kind)?.word
  return `${word ? word + ' ' : ''}${v.amount} ${v.unit}`.trim()
}

// Picking another type keeps the number; the unit becomes the first one of that type.
export function changeKind(v, kind) {
  if (kind === v.kind) return v
  if (kind === 'text') return { kind, text: formatMeasure(v) }
  const amount = v.amount ?? (v.L || v.H || v.W || '')
  const units = kindOf(kind).units
  const unit = units.some(([u]) => u === v.unit) ? v.unit : kind === 'dims' || kind === 'height' || kind === 'width' ? 'ft' : units[0][0]
  if (kind === 'dims') return { kind, L: amount, W: '', H: '', unit }
  if (kind === 'paper') return { kind, amount: amount || '1', unit, paper: 'A4' }
  return { kind, amount, unit }
}

// True when a size was started but has no number yet ("kg", "Height ft").
export function sizeIncomplete(text) {
  const v = parseMeasure(text)
  if (v.empty) return false
  if (v.kind === 'text') return false
  if (v.kind === 'dims') return !['L', 'W', 'H'].some((k) => Number(v[k]) > 0)
  return !(Number(v.amount) > 0)
}
