// Nursery plants and pots are sold by size in inches and every size has its own price.
// Each size is its own product, so the cart, orders and stock work as usual:
// "Plastic Pot" · unit "8 inch" · ₹50, "Plastic Pot" · "12 inch" · ₹90.
export const POT_INCHES = ['4', '6', '8', '10', '12', '14', '16', '18', '24']

export const isPotItem = (category, name) => category === 'nursery' && /\b(pots?|planters?|grow bags?|kundi|kundilu)\b|కుండీ/i.test(String(name || ''))
// Soil, seeds, tools… have their own units (kg, pack), not inches.
const NOT_PLANT = /\b(soil|cocopeat|coco ?peat|compost|vermicompost|fertili[sz]ers?|manure|seeds?|powder|oil|spray|sprayer|tools?|stand|can|lawn|grass|pebbles?|stones?|hose|pipe|gloves?|net)\b/i
const PLANT_UNIT = /^(1 ?)?(pcs?|plants?|pots?|unit|piece)?$|inch/i
// Everything a nursery sells by size: pots and all plants / trees.
export const isSizedItem = (category, name, unit) => isPotItem(category, name)
  || (category === 'nursery' && String(name || '').trim().length > 1 && !NOT_PLANT.test(name) && PLANT_UNIT.test(String(unit || '').trim()))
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
