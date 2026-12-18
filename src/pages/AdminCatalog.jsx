import SizeInput from './SizeInput'
import { sizeIncomplete } from '../measure'
import { useEffect, useMemo, useState } from 'react'
import { CATEGORIES, fetchMaster, searchMaster, saveMaster, deleteMaster, photoSuggestions, skipSuggestion } from '../store'
import { PhotoPicker } from './ShopProfile'
import { useShowMore, ShowMore } from './ui'

// Admin: Mee Bazar master catalog — the common items per category that new
// shop owners pick from (Owner → Products → 📚 Catalog). Add / edit items and
// upload one good photo per item; every shop that picks the item gets it.
const blank = (category) => ({ category, type: '', name: '', unit: '', mrp: '', emoji: '📦', image: null, barcode: '', active: true })

export default function AdminCatalog() {
  const [cat, setCat] = useState(CATEGORIES[0]?.id || 'grocery')
  const [items, setItems] = useState(null)
  const [q, setQ] = useState('')
  const [noPhoto, setNoPhoto] = useState(false)
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const [fresh, setFresh] = useState([]) // photographed in a shop, not in the catalog yet
  const [showFresh, setShowFresh] = useState(false)
  useEffect(() => { photoSuggestions().then(setFresh) }, [])
  async function skip(x) {
    const r = await skipSuggestion(x)
    if (r.error) return alert(r.error)
    setFresh((l) => l.filter((y) => y.category !== x.category || y.name !== x.name))
  }

  useEffect(() => {
    let live = true
    setItems(null)
    fetchMaster(cat).then((l) => live && setItems(l))
    return () => { live = false }
  }, [cat, tick])

  const fq = q.trim().toLowerCase()
  // Imported packs (thousands) are not listed whole: 2+ letters search the full catalog on the server.
  const [found, setFound] = useState(null)
  useEffect(() => {
    if (fq.length < 2) { setFound(null); return undefined }
    let live = true
    const t = setTimeout(() => searchMaster(cat, fq, 100).then((l) => live && setFound(l.filter((x) => x.category === cat))), 300)
    return () => { live = false; clearTimeout(t) }
  }, [fq, cat, tick])
  const list = useMemo(() => (found || items || []).filter((x) => (!noPhoto || !x.image)
    && (found || !fq || x.name.toLowerCase().includes(fq) || x.type.toLowerCase().includes(fq))), [items, found, noPhoto, fq])
  const [limit, sentinel, more] = useShowMore(60, fq + cat + noPhoto)
  const missing = (items || []).filter((x) => !x.image).length
  const types = [...new Set((items || []).map((x) => x.type).filter(Boolean))]

  async function save(e) {
    e.preventDefault()
    if (sizeIncomplete(edit.unit)) return alert('Type the size number')
    setBusy(true)
    const r = await saveMaster(edit)
    setBusy(false)
    if (r.error) return alert(r.error)
    if (edit.from) skip(edit.from) // done, also when the name was corrected
    setEdit(null); setTick((n) => n + 1)
  }
  async function remove(x) {
    if (!confirm(`Delete "${x.name}" from the master catalog? Shops that already added it keep their copy.`)) return
    const r = await deleteMaster(x.id)
    if (r.error) return alert(r.error)
    setEdit(null); setTick((n) => n + 1)
  }

  return (
    <>
      <h2 className="page-title">📚 Master catalog</h2>
      <small className="note">New shops pick items from this list (Products → 📚 Catalog). Add a clear photo for each item — every shop gets it.</small>
      <div className="row" style={{ gap: 8 }}>
        <select value={cat} onChange={(e) => { setCat(e.target.value); setEdit(null) }} style={{ flex: 1 }}>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
        <button className="btn primary sm" onClick={() => setEdit(blank(cat))}>+ Add item</button>
      </div>

      {fresh.length > 0 && <button type="button" className="btn block" onClick={() => setShowFresh(!showFresh)}>📷 Staff photos: {fresh.length} new items to check {showFresh ? '▴' : '▾'}</button>}
      {showFresh && fresh.map((x) => (
        <div key={x.category + x.name} className="card">
          <div className="row" style={{ gap: 10, justifyContent: 'flex-start' }}>
            <img src={x.image} alt="" width={64} height={64} loading="lazy" style={{ objectFit: 'cover', borderRadius: 10 }} />
            <div><b>{x.name}</b><br /><small className="muted">{CATEGORIES.find((c) => c.id === x.category)?.name || x.category} · {x.unit} · ₹{x.mrp} · {x.shop}</small></div>
          </div>
          <div className="actions">
            <button type="button" className="btn ghost sm" onClick={() => skip(x)}>✕ Not needed</button>
            <button type="button" className="btn primary sm" onClick={() => { setCat(x.category); setEdit({ ...blank(x.category), name: x.name, unit: x.unit, mrp: x.mrp, emoji: x.emoji, type: x.type, image: x.image, from: x }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>✅ Check & add</button>
          </div>
        </div>
      ))}

      {edit && (
        <form className="card form" onSubmit={save}>
          <h3>{edit.id ? 'Edit item' : 'New catalog item'}</h3>
          <PhotoPicker big url={edit.image} onChange={(u) => setEdit({ ...edit, image: u })} label="Add product photo" />
          {edit.image && <button type="button" className="btn ghost sm" onClick={() => setEdit({ ...edit, image: null })}>Remove photo</button>}
          <div className="grid2">
            <label>Name<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Toned Milk" /></label>
            <SizeInput key={edit.id || edit.from?.name || 'new'} value={edit.unit} onChange={(unit) => setEdit({ ...edit, unit })} />
            <label>Type
              <input list="mtypes" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })} placeholder="e.g. Milk" />
              <datalist id="mtypes">{types.map((t) => <option key={t} value={t} />)}</datalist>
            </label>
            <label>Usual MRP ₹<input type="number" min="0" value={edit.mrp ?? ''} onChange={(e) => setEdit({ ...edit, mrp: e.target.value })} /></label>
            <label>Icon (emoji)<input value={edit.emoji} maxLength={4} onChange={(e) => setEdit({ ...edit, emoji: e.target.value })} /></label>
            <label>Barcode (optional)<input value={edit.barcode} inputMode="numeric" onChange={(e) => setEdit({ ...edit, barcode: e.target.value })} /></label>
          </div>
          <label className="radio"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Show to shop owners</label>
          <div className="actions">
            {edit.id && <button type="button" className="btn ghost" onClick={() => remove(edit)}>🗑️ Delete</button>}
            <button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      )}

      <div className="search"><span>🔍</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" />{q && <button onClick={() => setQ('')}>✕</button>}</div>
      <div className="row">
        <small className="muted">{items ? (found ? `${found.length} found (common + imported packs)` : `${items.length} common items · ${missing} without photo · search to see imported packs`) : 'Loading…'}</small>
        <label className="radio"><input type="checkbox" checked={noPhoto} onChange={(e) => setNoPhoto(e.target.checked)} /> Only without photo</label>
      </div>
      <div className="products">
        {list.slice(0, limit).map((x) => (
          <div key={x.id} className={'product' + (x.active ? '' : ' oos')} onClick={() => setEdit({ ...x, mrp: x.mrp ?? '' })} style={{ cursor: 'pointer' }}>
            {x.image ? <img className="p-img" src={x.image} alt="" loading="lazy" /> : <div className="p-emoji">{x.emoji}</div>}
            <div className="p-info">
              <b>{x.name}</b>
              <small>{x.unit}{x.type ? ` · ${x.type}` : ''}{x.active ? '' : ' · hidden'}{x.image ? '' : ' · 📷 needs photo'}</small>
              {x.mrp != null && <div><span className="price">₹{x.mrp}</span></div>}
            </div>
          </div>
        ))}
      </div>
      <ShowMore shown={Math.min(limit, list.length)} total={list.length} sentinel={sentinel} more={more} />
    </>
  )
}
