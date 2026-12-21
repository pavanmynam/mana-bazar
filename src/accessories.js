// Mobile shop accessories (ear pods, chargers, cables, power banks, watches…): one catalog item is
// sold in many brands, qualities and colours. Brand + model go in the name, quality + watts / length
// in the unit, and every colour is its own product (own stock):
// "boAt Airdopes 141 Wireless Earbuds" · "Colour Black · Original" · ₹1,299.
import { isModelItem, isSmartphone, KEYPAD_TYPE } from './phones.js'

const EAR = ['boAt', 'Noise', 'Boult', 'Realme', 'OnePlus', 'JBL', 'Samsung', 'Apple', 'Sony', 'Mivi', 'pTron', 'Redmi', 'Oppo', 'Vivo', 'Portronics', 'Zebronics', 'Nothing', 'CMF', 'Fire-Boltt', 'Truke', 'Ubon']
const POWER = ['Samsung', 'Apple', 'Vivo', 'Oppo', 'Realme', 'Redmi', 'Mi', 'OnePlus', 'Motorola', 'boAt', 'Ambrane', 'Portronics', 'Anker', 'Belkin', 'Spigen', 'URBN', 'Stuffcool', 'pTron', 'Zebronics', 'Ubon', 'ERD', 'Syska']
const MEMORY = ['SanDisk', 'Samsung', 'HP', 'Kingston', 'Strontium', 'Transcend', 'Lexar', 'Consistent', 'EVM']
const WATCH = ['Noise', 'Fire-Boltt', 'boAt', 'Boult', 'Samsung', 'Apple', 'OnePlus', 'Redmi', 'Realme', 'CMF', 'Amazfit', 'Fastrack', 'Titan', 'Pebble']
const SPEAKER = ['boAt', 'JBL', 'Sony', 'Zebronics', 'Portronics', 'Mivi', 'pTron', 'Boult', 'Noise', 'Marshall', 'Ubon', 'iBall', 'F&D', 'Philips']
const OTHER = ['Portronics', 'Zebronics', 'Ambrane', 'boAt', 'pTron', 'Ubon', 'Spigen', 'Logitech', 'HP', 'Dell', 'TP-Link', 'D-Link', 'Philips', 'Syska', 'Mi', 'Digitek']
export const ALL_BRANDS = [...new Set([...EAR, ...POWER, ...MEMORY, ...WATCH, ...SPEAKER, ...OTHER])]
export const NO_BRAND = 'No brand'
export function brandsFor(name) {
  const n = String(name || '')
  if (/speaker|sound ?bar/i.test(n)) return SPEAKER
  if (/watch|band\b|strap/i.test(n) && !/neck/i.test(n)) return WATCH
  if (/ear|neck|head|air ?pod/i.test(n)) return EAR
  if (/memory|pen ?drive|card reader|\bssd\b|hard ?disk/i.test(n)) return MEMORY
  if (/charg|cable|power ?bank|adapter|otg|battery/i.test(n)) return POWER
  return OTHER
}
export const QUALITY = ['Original', 'Premium', 'Normal']
export const ITEM_COLOURS = ['Black', 'White', 'Blue', 'Red', 'Green', 'Pink', 'Grey', 'Silver', 'Gold', 'Purple', 'Yellow', 'Orange']
// Watts of a charger, length of a cable. Not asked when the item's name already says it.
export function specsFor(name) {
  const n = String(name || '')
  if (/cable/i.test(n) && !/protector|reader/i.test(n)) return ['Length', ['0.25 m', '1 m', '1.5 m', '2 m', '3 m']]
  if (/charger/i.test(n) && !/\d ?w\b/i.test(n) && !/watch/i.test(n)) return ['Watts', ['10W', '15W', '18W', '20W', '25W', '33W', '44W', '45W', '65W', '67W', '80W', '100W', '120W']]
  return null
}
// Look of a cover or glass; it goes in the name: "Black Silicone Back Cover".
export const looksFor = (name) => (/glass|guard|protector/i.test(name || '')
  ? ['Clear', 'Edge to Edge', 'Privacy', 'Matte', '11D', 'UV', 'Ceramic', 'Blue Light']
  : /flip|pouch/i.test(name || '') ? ['Leather', 'Wallet', 'Magnetic', 'Premium']
    : ['Silicone', 'Transparent', 'Leather', 'Hard', 'Shockproof', 'Printed', 'Magnetic', 'Kickstand', 'Premium'])

const clean = (s) => String(s || '').replace(/·/g, ' ').replace(/\s+/g, ' ').trim()
export const isAccessory = (category, name, type) => category === 'mobile' && type !== KEYPAD_TYPE && type !== 'Mobile phone' && type !== 'Smartphones' && clean(name).length > 1
  && !isModelItem(category, name) && !isSmartphone(category, name, type)
export const brandOf = (name) => ALL_BRANDS.find((b) => clean(name).toLowerCase().startsWith(b.toLowerCase() + ' ')) || ''
// The brand chip in the product form: puts the brand before the name, or swaps it.
export const withBrand = (name, b) => { const old = brandOf(name), rest = clean(clean(name).slice(old.length)); return old === b ? rest : `${b} ${rest}` }
export const lookName = (look, item) => clean(`${look?.brand || ''} ${look?.colour || ''} ${look?.type || ''} ${item}`)

export const newRow = (brand) => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, brand, model: '', quality: '', spec: '', colours: [], price: '', mrp: '', image: '' })
// One row -> its products, one for each colour.
export function rowItems(r, item, baseUnit) {
  const name = clean(`${r.brand === NO_BRAND ? '' : r.brand} ${r.model} ${item}`)
  const base = baseUnit && baseUnit !== '1 pc' ? baseUnit : ''
  const rest = [r.quality, r.spec || base].filter(Boolean).join(' · ')
  return (r.colours.length ? r.colours : ['']).map((c) => ({ name, unit: [c && `Colour ${c}`, rest].filter(Boolean).join(' · ') || '1 pc' }))
}
