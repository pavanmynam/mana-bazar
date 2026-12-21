import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, fetchMaster, searchMaster, saveProductsBulk, repriceShoes, uploadPhoto, offerMasterPhoto, isFieldStaff, isWebPhoto } from '../store'
import { cropPhoto } from '../crop'
import PriceRule, { priceFromRule } from './PriceRule'
import { PhotoStrip } from './NameSuggest'
import SizeInput from './SizeInput'
import { sizeIncomplete } from '../measure'
import { sizeFactor, scalePrice } from '../size'
import FishSizes from './FishSizes'
import SizeRows from './SizeRows'
import WeightRows from './WeightRows'
import { isWeighed, gramsOf, weightPrice } from '../weights'
import { isPotItem, isSizedItem, splitPotName, inchUnit } from '../pots'
import { isShoe, shoeRows, shoePlan, emptyShoe, shoeSummary } from '../footwear'
import ShoeOptions from './ShoeOptions'
import ModelOptions from './ModelOptions'
import StorageOptions from './StorageOptions'
import AccessoryOptions from './AccessoryOptions'
import LookOptions from './LookOptions'
import { isAccessory, rowItems, lookName } from '../accessories'
import { ON_SALE, KEYPAD_TYPE, isModelItem, hasModel, shopModels, modelRows, modelKey, UNIVERSAL, isPhoneType, isSmartphone, storageUnit } from '../phones'
import { fishUnit, parseFishUnit, isFishItem } from '../fish'

// Shop owner: "Add from Mee Bazar catalog". Shows the master list of common
// items for the shop's category (milk, groceries, footwear, bakery…) with
// names, sizes and photos already filled. The owner ticks what they sell,
// checks the price (pre-filled with the usual MRP) and saves them all at once.
// Items without a photo get a 📷 button — that photo also fills the master
// list for every other shop.
const BRAND_ORDER = [...ON_SALE.map(([b]) => b), KEYPAD_TYPE]
const brandAt = (t) => { const i = BRAND_ORDER.indexOf(t); return i < 0 ? 99 : i }
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Ticks and typed prices are also kept on the phone (per shop, 1 day), so a
// reload — or Android closing the app while the camera is open — loses nothing.
const DRAFT_MS = 24 * 60 * 60 * 1000
const draftKey = (shopId) => `mb_picker_${shopId}`
function readDraft(shopId) {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(shopId)))
    return d && Date.now() - d.at < DRAFT_MS && Array.isArray(d.rows) && d.rows.length ? d.rows : null
  } catch { return null }
}
function writeDraft(shopId, rows) {
  try {
    if (rows.length) localStorage.setItem(draftKey(shopId), JSON.stringify({ at: Date.now(), rows }))
    else localStorage.removeItem(draftKey(shopId))
  } catch { /* private mode / full */ }
}

// starter: tick every item of the category at the start (salesman "starter pack"):
// the owner only unticks what the shop doesn't sell.
export default function MasterPicker({ shop, existing, onClose, starter: starterNow = false }) {
  // Fixed when the list opens: the first save must not reload the list and drop the other ticks.
  const [starter] = useState(starterNow)
  const [draft] = useState(() => readDraft(shop.id))
  const [cat, setCat] = useState(shop.category)
  const [items, setItems] = useState(null) // rows of every category opened so far; null = nothing loaded yet
  const [loaded, setLoaded] = useState(() => new Set()) // categories already downloaded
  const inCat = loaded.has(cat)
  const [type, setType] = useState('')
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [hits, setHits] = useState(null) // ids found by the server search (thousands of packs), null = no search
  const [searching, setSearching] = useState(false)

  const have = useMemo(() => new Set(existing.map((p) => norm(p.name) + '|' + norm(p.unit))), [existing])

  // Live fish: one catalog row can add several products (pair / single × size).
  const haveFish = (x, per, size) => have.has(norm(x.name) + '|' + norm(fishUnit(per, size)))
  const inShop = useMemo(() => new Set(existing.filter((p) => parseFishUnit(p.unit)).map((p) => norm(p.name))), [existing])
  // Plants and pots: one catalog row can add several sizes (inches), each with its own price.
  const havePot = (x, n) => have.has(norm(x.name) + '|' + norm(n ? inchUnit(n) : x.unit))
  const potsInShop = useMemo(() => new Set(existing.map((p) => norm(p.name))), [existing])
  function potRow(m) {
    const { name, inch } = splitPotName(m.name)
    const x = { ...m, name, unit: isPotItem(m.category, m.name) ? '1 pc' : m.unit, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: potsInShop.has(norm(name)), busy: false, on: false }
    return { ...x, pot: { inch, sizes: inch && !havePot(x, inch) ? { [inch]: m.mrp ?? '' } : {} } }
  }
  // Vegetables and fruits: one catalog row can add several weights (kg / grams), each with its own price.
  const haveWt = (x, w) => have.has(norm(x.name) + '|' + norm(w))
  const wtBase = (x) => {
    const p = existing.find((e) => norm(e.name) === norm(x.name) && gramsOf(e.unit))
    return p ? { unit: p.unit, price: p.price } : { unit: x.unit, price: x.mrpIn }
  }
  const wtRow = (m) => ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: potsInShop.has(norm(m.name)), busy: false, on: false,
    wt: { sizes: haveWt(m, m.unit) ? {} : { [m.unit]: m.mrp ?? '' } } })
  // Shoes, slippers, socks: one catalog row adds many colours and sizes.
  const planOf = (x) => shoePlan(x.shoe, { name: x.name, price: x.price, images: x.image ? [x.image] : [] }, existing)
  const shoeRow = (m) => ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: potsInShop.has(norm(m.name)), busy: false, on: false, shoe: emptyShoe })
  // Covers and tempered glass: one catalog row adds many phone models.
  const isPhone = (m) => isModelItem(m.category, m.name) && !m.barcode
  const phoneRow = (m) => ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: potsInShop.has(norm(m.name)), busy: false, on: false, phone: {} })
  // Smartphones: one catalog row adds each RAM / storage the shop has, each with its own price.
  const isGb = (m) => isSmartphone(m.category, m.name, m.type) && isPhoneType(m.type) && !m.barcode
  const gbUnits = (x, v) => (x.colours?.length ? x.colours.map((c) => `Colour ${c} · ${storageUnit(v)}`) : [storageUnit(v)])
    .filter((u) => !existing.some((p) => modelKey(p.name) === modelKey(x.name) && modelKey(p.unit) === modelKey(u)))
  const haveGb = (x, v) => !gbUnits(x, v).length
  const gbRow = (m) => ({ ...m, price: '', mrpIn: '', dup: false, added: potsInShop.has(norm(m.name)), busy: false, on: false, gb: {} })
  // Ear pods, chargers, cables…: one catalog row adds several brands, qualities and colours (src/accessories.js).
  const isEar = (m) => isAccessory(m.category, m.name, m.type) && m.curated && !m.barcode
  const earRow = (m) => ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: potsInShop.has(norm(m.name)), busy: false, on: false, ear: [] })
  const haveItem = (n, u) => existing.some((p) => modelKey(p.name) === modelKey(n) && modelKey(p.unit) === modelKey(u))
  const toRow = (m) => isEar(m) ? earRow(m) : isPhone(m) ? phoneRow(m) : isGb(m) ? gbRow(m) : isShoe(m.category, m.name) && !m.barcode && (!m.unit || m.unit === '1 pair') ? shoeRow(m) : isWeighed(m.category, m.unit) && !m.barcode ? wtRow(m) : isSizedItem(m.category, m.name, m.unit) ? potRow(m) : isFishItem(m.category, m.type, m.unit) ? ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: false, added: inShop.has(norm(m.name)),
    fish: { per: parseFishUnit(m.unit).per, sizes: {} }, busy: false, on: false }) : ({ ...m, price: m.mrp ?? '', mrpIn: m.mrp ?? '', dup: have.has(norm(m.name) + '|' + norm(m.unit)), busy: false, on: false })

  // First the common (curated) items of the category; the big catalog only through search.
  // Opening another category adds its rows: ticks in the earlier ones always stay.
  useEffect(() => {
    let live = true
    setType(''); setHits(null)
    if (loaded.has(cat)) return undefined
    fetchMaster(cat).then((list) => {
      if (!live) return
      setItems((old) => {
        // First load: bring back what was ticked before a reload (not what was saved meanwhile).
        const before = old || (draft || []).map((x) => (!x.ear && isEar(x) ? { ...x, ear: [] } : !x.phone && isPhone(x) ? { ...x, phone: {}, unit: '1 pc' } : x)).map((x) => ({ ...x, busy: false, dup: !x.fish && !x.pot && !x.wt && !x.shoe && !x.phone && !x.gb && !x.ear && have.has(norm(x.name) + '|' + norm(x.unit)) })).map((x) => (x.dup ? { ...x, on: false } : x))
        const ids = new Set(before.map((x) => x.id))
        const fresh = list.filter((m) => m.active && !ids.has(m.id)).map(toRow)
          .map((x) => ({ ...x, on: starter && !draft && !x.dup && !x.added && !x.shoe && !x.phone && !x.ear && !isPhoneType(x.type) && cat === shop.category }))
        return [...before, ...fresh]
      })
      setLoaded((l) => new Set(l).add(cat))
    })
    return () => { live = false }
  }, [cat]) // eslint-disable-line react-hooks/exhaustive-deps

  const firstDraft = useRef(true)
  useEffect(() => {
    if (!items) return undefined
    if (firstDraft.current) { firstDraft.current = false; return undefined }
    const t = setTimeout(() => writeDraft(shop.id, items.filter((x) => x.on)), 400)
    return () => clearTimeout(t)
  }, [items, shop.id])

  // The shop's products were reloaded (after a save, or coming back to the app):
  // only update "already in your shop" — never lose ticks and prices being typed.
  useEffect(() => {
    setItems((list) => list && list.map((x) => (x.fish ? { ...x, added: inShop.has(norm(x.name)) } : x.pot || x.wt || x.shoe || x.phone || x.gb || x.ear ? { ...x, added: potsInShop.has(norm(x.name)) }
      : x.on ? x : { ...x, dup: have.has(norm(x.name) + '|' + norm(x.unit)) })))
  }, [have, inShop, potsInShop])

  const fq = norm(q)
  useEffect(() => {
    if (fq.length < 2 || !items) { setHits(null); setSearching(false); return undefined }
    let live = true
    setSearching(true)
    const t = setTimeout(() => {
      searchMaster(cat, fq, 60).then((found) => {
        if (!live) return
        // keep what is already on screen (ticks, prices); add the new finds
        setItems((list) => {
          const ids = new Set(list.map((x) => x.id))
          return [...list, ...found.filter((m) => !ids.has(m.id)).map(toRow)]
        })
        setHits(found.map((m) => m.id)); setSearching(false)
      })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [fq, cat, !items]) // eslint-disable-line react-hooks/exhaustive-deps

  const types = useMemo(() => [...new Set((items || []).filter((x) => x.curated && x.category === cat).map((x) => x.type).filter(Boolean))].sort((a, b) => brandAt(a) - brandAt(b)), [items, cat])
  // "All" shows the accessories first; the long list of phones comes after them.
  const phonesLast = (l) => (l.some((x) => isPhoneType(x.type)) ? [...l.filter((x) => !isPhoneType(x.type)), ...l.filter((x) => isPhoneType(x.type))] : l)
  const byId = useMemo(() => new Map((items || []).map((x) => [x.id, x])), [items])
  const shown = hits && fq.length >= 2
    ? hits.map((id) => byId.get(id)).filter((x) => x && (!type || x.type === type))
    : phonesLast((items || []).filter((x) => ((x.curated && x.category === cat) || (x.on && (x.category === cat || !x.curated))) && (!type || x.type === type) && (!fq || norm(x.name).includes(fq))))
  const set = (id, patch) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const chosen = (items || []).filter((x) => x.on)
  // Models the shop has for other covers / glass, or just picked for another ticked item.
  const minePhones = (x) => [...new Map([...shopModels(existing), ...chosen.filter((y) => y.phone && y.id !== x.id).flatMap((y) => Object.keys(y.phone))]
    .filter((m) => m !== UNIVERSAL).map((m) => [modelKey(m), m])).values()]
  const tickable = shown.filter((x) => !x.dup && !((x.pot || x.wt || x.shoe || x.phone || x.gb || x.ear) && x.added)) // in the shop already: only by hand, to add a size
  const allShownOn = tickable.length > 0 && tickable.every((x) => x.on)

  function tickAll() {
    const ids = new Set(tickable.map((x) => x.id))
    setItems((list) => list.map((x) => (ids.has(x.id) ? { ...x, on: !allShownOn } : x)))
  }

  async function addPhoto(x, e) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    const file = raw && await cropPhoto(raw)
    if (!file) return
    set(x.id, { busy: true })
    const r = await uploadPhoto(file)
    if (r.error) { set(x.id, { busy: false }); return alert(r.error) }
    set(x.id, { image: r.url, busy: false, own: true })
    offerMasterPhoto(x.id, r.url, true)
  }

  // Why a ticked item can't be saved yet ('' = ready).
  const problem = (x) => {
    if (x.ear) {
      const all = x.ear.flatMap((r) => rowItems(r, x.name, x.unit))
      if (!all.length || new Set(all.map((i) => modelKey(`${i.name}|${i.unit}`))).size < all.length || all.some((i) => haveItem(i.name, i.unit))) return 'brand'
      return !x.ear.every((r) => Number(r.price) > 0) ? 'price' : x.ear.some((r) => Number(r.mrp) > 0 && Number(r.mrp) < Number(r.price)) ? 'mrp' : ''
    }
    if (x.gb) return !Object.keys(x.gb).some((v) => !haveGb(x, v)) ? 'gb' : Object.values(x.gb).every((p) => Number(p) > 0) ? '' : 'price'
    if (x.phone) return !Object.keys(x.phone).length || Object.keys(x.phone).some((m) => hasModel(existing, lookName(x.look, x.name), m)) ? 'model' : modelRows(x.phone, x.price).every((r) => r.price > 0) ? '' : 'price'
    if (x.shoe) { const d = planOf(x); return (!Object.keys(x.shoe.sizes).length && !Object.keys(x.shoe.colours).length) || d.ask ? 'size' : [...d.add, ...d.update].every((r) => r.price > 0) ? '' : 'price' }
    if (x.fish) {
      const prices = Object.values(x.fish.sizes)
      if (!prices.length && haveFish(x, x.fish.per, '')) return 'size'
      return (prices.length ? prices : [x.price]).every((p) => Number(p) > 0) ? '' : 'price'
    }
    if (x.wt) {
      const prices = Object.values(x.wt.sizes)
      return !prices.length ? 'size' : prices.every((p) => Number(p) > 0) ? '' : 'price'
    }
    if (x.pot) {
      const prices = Object.values(x.pot.sizes)
      if (!prices.length && (havePot(x, '') || !String(x.unit || '').trim() || sizeIncomplete(x.unit))) return 'size'
      return (prices.length ? prices : [x.price]).every((p) => Number(p) > 0) ? '' : 'price'
    }
    if (!String(x.unit || '').trim() || sizeIncomplete(x.unit)) return 'size'
    if (!(Number(x.price) > 0)) return 'price'
    if (Number(x.mrpIn) > 0 && Number(x.mrpIn) < Number(x.price)) return 'mrp'
    return ''
  }
  const [checked, setChecked] = useState(false) // after the first Save: mark rows that still need something
  function showFirst(id) {
    const row = byId.get(id)
    setQ(''); setType('')
    if (row?.curated && row.category !== cat) setCat(row.category) // ticked in another category: go there
    setTimeout(() => document.getElementById('mp-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)
  }

  // Saves every ticked item that is ready. Items without a price / size stay
  // ticked and marked in red, so nothing is lost and nothing wrong goes live.
  async function saveAll() {
    if (!chosen.length) return setErr('Tick the items you sell')
    const ready = chosen.filter((x) => !problem(x))
    const wait = chosen.filter((x) => problem(x))
    setChecked(true)
    const need = { price: 0, size: 0, mrp: 0, model: 0, gb: 0, brand: 0 }
    wait.forEach((x) => { need[problem(x)]++ })
    const needText = [need.price && `${need.price} items ki price`, need.size && `${need.size} items ki size`, need.brand && `${need.brand} items ki brand / model`, need.gb && `${need.gb} phones ki RAM / storage`, need.model && `${need.model} items ki phone model`, need.mrp && `${need.mrp} items lo MRP < price`].filter(Boolean).join(', ')
    if (!ready.length) { setErr(`❗ ${needText} pettandi (red lo unnayi)`); showFirst(wait[0].id); return }
    setErr(''); setSaving(true)
    let changed = 0
    for (const x of ready.filter((y) => y.shoe)) {
      const { update } = planOf(x)
      if (!update.length) continue
      const u = await repriceShoes(update, { mrp: x.mrpIn, ...(String(x.stockQty ?? '').trim() ? { stockQty: x.stockQty } : {}) })
      if (u.error) { setSaving(false); return setErr(u.error) }
      changed += update.length
    }
    const list = ready.flatMap((x) => {
      if (x.shoe) return planOf(x).add.map((r) => ({ name: planOf(x).name, unit: r.unit, emoji: x.emoji, type: x.type, stockQty: x.stockQty, images: r.images, price: r.price, mrp: Math.max(Number(x.mrpIn) || 0, r.price) }))
      if (x.ear) return x.ear.flatMap((r) => rowItems(r, x.name, x.unit).map((i) => ({ ...i, emoji: x.emoji, type: x.type, images: r.image || x.image ? [r.image || x.image] : [], price: Number(r.price), mrp: Math.max(Number(r.mrp) || 0, Number(r.price)) })))
      if (x.gb) return Object.entries(x.gb).flatMap(([v, p]) => gbUnits(x, v).map((unit) => ({ name: x.name, unit, emoji: x.emoji, type: x.type, images: x.image ? [x.image] : [], price: Number(p), mrp: Number(p) })))
      if (x.phone) return modelRows(x.phone, x.price).map((r) => ({ name: lookName(x.look, x.name), unit: r.unit, emoji: x.emoji, type: x.type, stockQty: x.stockQty, images: x.image ? [x.image] : [], price: r.price, mrp: Math.max(Number(x.mrpIn) || 0, r.price) }))
      if (x.fish) {
        const sizes = Object.entries(x.fish.sizes)
        return (sizes.length ? sizes : [['', x.price]]).map(([s, p]) => ({
          name: x.name, unit: fishUnit(x.fish.per, s), emoji: x.emoji, type: x.type, images: x.image ? [x.image] : [], price: Number(p), mrp: Number(p),
        }))
      }
      if (x.wt) {
        const sizes = Object.entries(x.wt.sizes)
        return sizes.map(([w, p]) => {
          // the MRP box is for the catalog weight; an item already in the shop follows the shop's own price
          const mrp = x.added ? p : scalePrice(x.mrpIn, sizeFactor(x.unit, w))
          return { name: x.name, unit: w, emoji: x.emoji, type: x.type, stockQty: sizes.length === 1 ? x.stockQty : undefined, images: x.image ? [x.image] : [],
            price: Number(p), mrp: Number(mrp) >= Number(p) ? Number(mrp) : Number(p) }
        })
      }
      if (x.pot) {
        const sizes = Object.entries(x.pot.sizes)
        return (sizes.length ? sizes : [['', x.price]]).map(([n, p]) => ({
          name: x.name, unit: n ? inchUnit(n) : x.unit, emoji: x.emoji, type: x.type, stockQty: n ? undefined : x.stockQty, images: x.image ? [x.image] : [], price: Number(p),
          // the catalog MRP is for the size in its name only
          mrp: n === x.pot.inch && Number(x.mrpIn) >= Number(p) ? Number(x.mrpIn) : Number(p),
        }))
      }
      const price = Number(x.price)
      return {
        name: x.name, unit: x.unit, emoji: x.emoji, type: x.type, barcode: x.barcode, stockQty: x.stockQty,
        images: x.image ? [x.image] : [], price, mrp: Number(x.mrpIn) >= price ? Number(x.mrpIn) : price,
      }
    })
    const r = list.length ? await saveProductsBulk(shop.id, list) : { ok: true, count: 0 }
    if (!r.error) r.count += changed
    setSaving(false)
    if (r.error) return setErr(r.error)
    const done = new Set(ready.map((x) => x.id))
    setItems((list) => list.map((x) => (done.has(x.id) ? { ...x, on: false, dup: !x.fish && !x.pot && !x.wt && !x.shoe && !x.phone && !x.gb && !x.ear, added: true, ...(x.ear ? { ear: [] } : {}), ...(x.gb ? { gb: {}, colours: [] } : {}), ...(x.phone ? { phone: {}, look: {} } : {}), ...(x.shoe ? { shoe: emptyShoe } : {}), ...(x.wt ? { wt: { sizes: {} } } : {}), ...(x.fish ? { fish: { ...x.fish, sizes: {} } } : {}), ...(x.pot ? { pot: { ...x.pot, sizes: {} } } : {}) } : x)))
    if (wait.length) {
      setErr(`✅ ${r.count} items save ayyayi. ❗ Inka ${needText} petti malli Save nokkandi (red lo unnayi)`)
      showFirst(wait[0].id)
      return
    }
    alert(changed ? `✅ ${r.count} items saved (${changed} price changed)` : `✅ ${r.count} items added to the shop`)
    close()
  }

  // Saved or cancelled: forget the kept ticks. (✕ keeps them for the next time.)
  function close() {
    setItems([]) // also stops a pending draft write from bringing them back
    writeDraft(shop.id, [])
    onClose()
  }

  const catName = CATEGORIES.find((c) => c.id === cat)
  return (
    <div className="card form vscan">
      <div className="row"><h3>📚 Mee Bazar catalog</h3><button className="btn ghost sm" onClick={onClose}>✕</button></div>
      <small className="note">
        {starter
          ? <>⭐ <b>Starter pack:</b> all common items are ticked — <b>untick</b> what this shop doesn't sell, set the price rule, and save.</>
          : <>Tick the items you sell. Names, sizes and photos are ready — just check the <b>price</b> (we filled the usual MRP) and save.</>}
      </small>
      <label>Category
        <select value={cat} onChange={(e) => { setErr(''); setCat(e.target.value) }}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.name}{c.id === shop.category ? ' (your shop)' : ''}</option>
          ))}
        </select>
      </label>

      {!inCat && <div className="center"><p>Loading {catName?.name || ''} items…</p></div>}
      {inCat && !items.some((x) => x.on || x.category === cat) && <div className="empty">No catalog items for this category yet. Use + Add Product or 📹 Video.</div>}

      {inCat && items.some((x) => x.on || x.category === cat) && (
        <>
          {types.length > 1 && (
            <div className="chips scroll">
              <button type="button" className={'chip' + (!type ? ' active' : '')} onClick={() => setType('')}>All</button>
              {types.map((t) => <button type="button" key={t} className={'chip' + (type === t ? ' active' : '')} onClick={() => setType(t)}>{isPhoneType(t) ? `📱 ${t}` : t}</button>)}
            </div>
          )}
          <PriceRule onApply={(pct) => setItems((list) => list.map((x) => {
            if (!(Number(x.mrpIn) > 0)) return x
            const price = priceFromRule(x.mrpIn, pct)
            const pot = x.pot && x.pot.inch in x.pot.sizes ? { pot: { ...x.pot, sizes: { ...x.pot.sizes, [x.pot.inch]: price } } } : {}
            const wt = x.wt ? { wt: { sizes: Object.fromEntries(Object.keys(x.wt.sizes).map((w) => [w, weightPrice(price, x.unit, w)])) } } : {}
            return { ...x, price, ref: null, ...pot, ...wt }
          }))} />
          <div className="search"><span>🔍</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search 10,000+ items: maggi, surf, tata salt…" />{q && <button onClick={() => setQ('')}>✕</button>}</div>
          <div className="pick-top">
            <div className="row">
              <small className="muted">{searching ? 'Searching…' : `${shown.length} items`} · <b>{chosen.length} ticked</b></small>
              <button type="button" className="btn sm" onClick={tickAll}>{allShownOn ? 'Untick all' : '☑️ Tick all'}</button>
            </div>
            {chosen.length > 0 && (
              <button className="btn primary block" disabled={saving} onClick={saveAll}>{saving ? 'Saving…' : `✅ Save — add ${chosen.length} items`}</button>
            )}
            {err && <small className={err.startsWith('✅') ? 'pick-msg ok' : 'pick-msg'}>{err}</small>}
          </div>

          <small className="muted" style={{ display: 'block', margin: '6px 0' }}>📷 Photo unna items ki malli photo teeyakkarledu, ade vastundi.{isFieldStaff() ? ' Photo leni vaatiki, pakkana 📷 unna vaatiki (internet photo) okkasari teeyandi — anni shops ki vastundi.' : ' Photo leni vaatiki matrame teeyandi.'}</small>
          {shown.map((x) => (
            <div key={x.id} id={'mp-' + x.id} className={'vscan-item pick-item' + (x.on ? ' on' : '') + (checked && x.on && problem(x) ? ' need' : '')}>
              <div className={'vscan-head' + (x.image ? '' : ' with-find')}>
                <input type="checkbox" checked={x.on || x.dup} disabled={x.dup} onChange={(e) => set(x.id, { on: e.target.checked })} aria-label={`Add ${x.name}`} />
                {x.image
                  ? <img src={x.image} alt="" className="vscan-thumb" loading="lazy" />
                  : (
                    <label className="vscan-thumb emoji" title="Add photo" style={{ cursor: 'pointer' }}>
                      {x.busy ? '⏳' : x.emoji}
                      <input type="file" accept="image/*" onChange={(e) => addPhoto(x, e)} hidden />
                    </label>
                  )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div onClick={() => !x.dup && set(x.id, { on: !x.on })}>
                    <b className="pick-name">{x.name}</b>
                    <div><small className="pick-sub">{x.ear ? (x.ear.length ? `${x.ear.length} brands / models` : 'brands') : x.gb ? (Object.keys(x.gb).map(storageUnit).join(', ') || 'RAM / storage') : x.phone ? (Object.keys(x.phone).length ? `${Object.keys(x.phone).length} models` : 'phone models') : x.shoe && (Object.keys(x.shoe.sizes).length || Object.keys(x.shoe.colours).length) ? shoeSummary(shoeRows(x.shoe, 1, [], () => false)) : x.shoe ? 'colours, sizes' : x.wt ? Object.keys(x.wt.sizes).join(', ') || x.unit : x.pot && Object.keys(x.pot.sizes).length ? Object.keys(x.pot.sizes).map((n) => `${n} inch`).join(', ') : x.unit}{x.type ? ` · ${x.type}` : ''}{x.ear && x.added ? ' · ✔ in your shop, tick to add brands' : x.gb && x.added ? ' · ✔ in your shop, tick to add another storage' : x.phone && x.added ? ' · ✔ in your shop, tick to add models' : x.shoe && x.added ? ' · ✔ in your shop, tick to add colours / sizes / another model' : (x.fish || x.pot) && x.added ? ' · ✔ in your shop, tick to add a size' : x.wt && x.added ? ' · ✔ in your shop, add kg / grams' : ''}{!x.image ? ' · tap icon to add photo' : ''}</small></div>
                  </div>
                  {x.wt && (
                    <WeightRows name={x.name} sizes={x.wt.sizes} base={wtBase(x)} checked={checked && x.on} have={(w) => haveWt(x, w)}
                      onSizes={(sizes) => set(x.id, { wt: { sizes }, on: Object.keys(sizes).length > 0 })}
                      onOther={() => set(x.id, { wt: null, unit: '1 pc', price: '', mrpIn: '', ref: null, dup: haveWt(x, '1 pc'), on: !haveWt(x, '1 pc') })} />
                  )}
                  {x.pot && (
                    <SizeRows name={x.name} sizes={x.pot.sizes} price={x.price} checked={checked && x.on} have={(n) => havePot(x, n)}
                      onPrice={(price) => set(x.id, { price, ref: null, on: true })}
                      onSizes={(sizes) => set(x.id, { pot: { ...x.pot, sizes }, on: true })} />
                  )}
                </div>
                {!x.on && isWebPhoto(x.image) && isFieldStaff() && (
                  <label className="btn sm" title="This is an internet photo. Take a real one for every shop." style={{ cursor: 'pointer', margin: 0 }}>
                    {x.busy ? '⏳' : '📷'}<input type="file" accept="image/*" onChange={(e) => addPhoto(x, e)} hidden />
                  </label>
                )}
                {!x.image && <button type="button" className="btn sm" onClick={() => set(x.id, { findPhoto: !x.findPhoto })} aria-label="Find photo online">🔍</button>}
              </div>
              {x.on && (!x.image || x.own || isWebPhoto(x.image)) && (
                <div className="pick-photo">
                  <label className="btn">{x.busy ? '⏳' : '📷'} Camera<input type="file" accept="image/*" capture="environment" disabled={x.busy} onChange={(e) => addPhoto(x, e)} hidden /></label>
                  <label className="btn">{x.busy ? '⏳' : '🖼️'} Upload photo<input type="file" accept="image/*" disabled={x.busy} onChange={(e) => addPhoto(x, e)} hidden /></label>
                </div>
              )}
              {!x.image && x.findPhoto && <PhotoStrip q={x.name} onPhoto={(u) => { set(x.id, { image: u, findPhoto: false }); offerMasterPhoto(x.id, u) }} />}
              {x.dup
                ? <small className="muted">✔ Already in your shop</small>
                : x.on && x.fish ? (
                  <FishSizes value={x.fish} price={x.price} checked={checked} have={(s) => haveFish(x, x.fish.per, s)}
                    onPrice={(price) => set(x.id, { price, ref: null })}
                    onSizes={(sizes) => set(x.id, { fish: { ...x.fish, sizes } })}
                    onPer={(per) => {
                      if (per === x.fish.per) return
                      // 1 pair = 2 fish: only our own filled-in price is changed, never one the owner typed.
                      const f = per === 'pair' ? 2 : 0.5
                      const auto = String(x.price) === String(x.mrpIn)
                      const sizes = Object.fromEntries(Object.entries(x.fish.sizes).filter(([s]) => !haveFish(x, per, s)))
                      set(x.id, { unit: fishUnit(per), fish: { per, sizes }, mrpIn: scalePrice(x.mrpIn, f), price: auto ? scalePrice(x.price, f) : x.price })
                    }} />
                ) : x.on && x.ear ? (
                  <AccessoryOptions item={x.name} unit={x.unit} rows={x.ear} have={haveItem} checked={checked}
                    onChange={(f) => setItems((list) => list.map((y) => (y.id === x.id ? { ...y, ear: f(y.ear) } : y)))} />
                ) : x.on && x.gb ? (
                  <StorageOptions name={x.name} value={x.gb} have={(v) => haveGb(x, v)} checked={checked} onChange={(gb) => set(x.id, { gb })}
                    colours={x.colours} onColours={(colours) => set(x.id, { colours })} />
                ) : x.on && x.phone ? (
                  <>
                    <LookOptions item={x.name} look={x.look} onChange={(look) => set(x.id, { look })} />
                    <ModelOptions name={x.name} models={x.phone} price={x.price} checked={checked} have={(m) => hasModel(existing, lookName(x.look, x.name), m)}
                      mine={minePhones(x)} onChange={(phone) => set(x.id, { phone })} />
                    <div className="vscan-grid size3">
                      <label className={'need' + (checked && problem(x) === 'price' ? ' miss' : '')}>Your price ₹<input type="number" min="0" inputMode="decimal" value={x.price} onChange={(e) => set(x.id, { price: e.target.value, ref: null })} /></label>
                      <label>MRP ₹<input type="number" min="0" inputMode="decimal" value={x.mrpIn} onChange={(e) => set(x.id, { mrpIn: e.target.value, ref: null })} /></label>
                      <label>Okko model stock<input type="number" min="0" inputMode="numeric" value={x.stockQty ?? ''} onChange={(e) => set(x.id, { stockQty: e.target.value })} placeholder="stock" /></label>
                    </div>
                  </>
                ) : x.on && x.shoe ? (
                  <>
                    <ShoeOptions name={x.name} value={x.shoe} price={x.price} plan={planOf(x)} products={existing}
                      onChange={(v) => setItems((list) => list.map((y) => (y.id === x.id ? { ...y, shoe: typeof v === 'function' ? v(y.shoe) : v } : y)))} />
                    {checked && problem(x) === 'size' && <small className="error-text">{planOf(x).ask ? '“Vere model” leda “Ade item” okati nokkandi' : 'Colour leda size nokkandi'}</small>}
                    <div className="vscan-grid size3">
                      <label className={'need' + (checked && problem(x) === 'price' ? ' miss' : '')}>Your price ₹<input type="number" min="0" inputMode="decimal" value={x.price} onChange={(e) => set(x.id, { price: e.target.value, ref: null })} /></label>
                      <label>MRP ₹<input type="number" min="0" inputMode="decimal" value={x.mrpIn} onChange={(e) => set(x.id, { mrpIn: e.target.value, ref: null })} /></label>
                      <label>Okko size stock<input type="number" min="0" inputMode="numeric" value={x.stockQty ?? ''} onChange={(e) => set(x.id, { stockQty: e.target.value })} placeholder="stock" /></label>
                    </div>
                  </>
                ) : x.on && !(x.pot && (Object.keys(x.pot.sizes).length || havePot(x, ''))) && (
                  <div className="vscan-grid size3">
                    {!x.wt && <SizeInput value={x.unit} price={x.price} onChange={(unit) => {
                      // A bigger / smaller pack: scale the prices with it (2 kg = 2 × 1 kg).
                      // ref = the size and prices before the first size change, so retyping
                      // the number or switching kg → g never compounds rounding.
                      const ref = x.ref || { unit: x.unit, price: x.price, mrp: x.mrpIn }
                      const f = sizeFactor(ref.unit, unit)
                      set(x.id, f ? { unit, ref, price: scalePrice(ref.price, f), mrpIn: scalePrice(ref.mrp, f) } : { unit, ref })
                    }} />}
                    {!x.pot && !x.wt && <label className={'need' + (checked && problem(x) === 'price' ? ' miss' : '')}>Your price ₹<input type="number" min="0" inputMode="decimal" value={x.price} onChange={(e) => set(x.id, { price: e.target.value, ref: null })} /></label>}
                    <label>MRP ₹{x.wt ? ` (${x.unit})` : ''}<input type="number" min="0" inputMode="decimal" value={x.mrpIn} onChange={(e) => set(x.id, { mrpIn: e.target.value, ref: null })} /></label>
                    {!(x.wt && Object.keys(x.wt.sizes).length > 1) && <label>Quantity in shop<input type="number" min="0" inputMode="numeric" value={x.stockQty ?? ''} onChange={(e) => set(x.id, { stockQty: e.target.value })} placeholder="stock" /></label>}
                  </div>
                )}
            </div>
          ))}

          {hits && !searching && fq.length >= 2 && !shown.length && <div className="empty">Not in the catalog. Use <b>+ Add Product</b> or ⚡ Fast scan.</div>}
          <small className="muted">Packed-product data: Open Food Facts, Open Beauty Facts, Open Products Facts (ODbL).</small>
          {err && <small className="error-text">{err}</small>}
          <div className="actions">
            <button className="btn ghost" disabled={saving} onClick={close}>Cancel</button>
            <button className="btn primary" disabled={saving || !chosen.length} onClick={saveAll}>{saving ? 'Saving…' : `✅ Add ${chosen.length} items`}</button>
          </div>
        </>
      )}
    </div>
  )
}
