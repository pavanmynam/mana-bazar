// Nursery pots are sold by size in inches and every size has its own price.
// Each size is its own product, so the cart, orders and stock work as usual:
// "Plastic Pot" · unit "8 inch" · ₹50, "Plastic Pot" · "12 inch" · ₹90.
export const POT_INCHES = ['4', '6', '8', '10', '12', '14', '16', '18', '24']

export const isPotItem = (category, name) => category === 'nursery' && /\b(pots?|planters?|grow bags?|kundi|kundilu)\b|కుండీ/i.test(String(name || ''))
export const inchUnit = (n) => (n ? `${n} inch` : '1 pc')
// "8 inch" -> "8"; '' when the size is not in inches.
export const parseInch = (unit) => (String(unit || '').trim().match(/^(\d+(?:\.\d+)?) ?inch(?:es)?$/i) || [])[1] || ''
// "Plastic Pot (10 inch)" -> { name: 'Plastic Pot', inch: '10' }
export function splitPotName(text) {
  const s = String(text || '').trim()
  const m = s.match(/^(.*\S)\s*\(?\b(\d+(?:\.\d+)?)\s*inch(?:es)?\)?$/i)
  return m ? { name: m[1].replace(/\s*\($/, '').trim(), inch: m[2] } : { name: s, inch: '' }
}
export const sortInches = (list) => [...list].sort((a, b) => Number(a) - Number(b))
