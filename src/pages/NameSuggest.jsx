import { useEffect, useRef, useState } from 'react'
import { masterFor, matchMaster, searchWeb, importPhoto } from '../productInfo'
import { searchMaster } from '../store'

// Suggestions under a product name box: type 2–3 letters and pick.
// 📚 = Mee Bazar catalog of this shop's category (size, MRP, type filled),
// 🌐 = branded pack from the internet (name, size and photo filled).
// onPick({ name, unit, mrp, type, emoji, image, webImage, masterId })
export function NameSuggest({ category, value, onPick, hide = false }) {
  const [master, setMaster] = useState([])
  const [found, setFound] = useState([]) // server search of the whole catalog
  const [web, setWeb] = useState([])
  const [webBusy, setWebBusy] = useState(false)
  const [closed, setClosed] = useState(false)
  const last = useRef('')

  useEffect(() => { masterFor(category).then(setMaster) }, [category])
  useEffect(() => { if (value !== last.current) setClosed(false) }, [value])

  const q = String(value || '').trim()
  const local = q.length >= 2 ? matchMaster(master, q, 8) : []
  const fromMaster = [...local, ...found.filter((f) => !local.some((m) => m.id === f.id))].slice(0, 8)

  useEffect(() => {
    if (hide || closed || q.length < 2) { setFound([]); return undefined }
    let live = true
    const t = setTimeout(() => { searchMaster(category, q, 8).then((l) => { if (live) setFound(l) }) }, 220)
    return () => { live = false; clearTimeout(t) }
  }, [q, category, hide, closed])
  // Packs already in the catalog are shown once, as 📚.
  const known = new Set(fromMaster.flatMap((m) => [m.barcode, m.name.toLowerCase()]).filter(Boolean))
  const webNew = web.filter((w) => !known.has(w.code) && !known.has(w.name.toLowerCase()))

  useEffect(() => {
    if (hide || closed || q.replace(/\s+/g, '').length < 4) { setWeb([]); setWebBusy(false); return undefined }
    const ctl = new AbortController()
    setWebBusy(true)
    const t = setTimeout(() => {
      searchWeb(q, ctl.signal).then((list) => { if (!ctl.signal.aborted) { setWeb(list); setWebBusy(false) } })
    }, 450)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q, hide, closed])

  if (hide || closed || q.length < 2 || (!fromMaster.length && !webNew.length && !webBusy)) return null
  const pick = (x) => { last.current = x.name; setClosed(true); onPick(x) }
  return (
    <div className="name-suggest" role="listbox">
      {fromMaster.map((m) => (
        <button type="button" key={'m' + m.id} className="ns-row" onClick={() => pick({ name: m.name, unit: m.unit, mrp: m.mrp, type: m.type, emoji: m.emoji, image: m.image, barcode: m.barcode, masterId: m.id })}>
          {m.image ? <img src={m.image} alt="" /> : <span className="ns-emoji">{m.emoji}</span>}
          <span className="ns-text"><b>{m.name}</b><small>📚 {m.unit}{m.mrp ? ` · MRP ₹${m.mrp}` : ''}{m.type ? ` · ${m.type}` : ''}</small></span>
        </button>
      ))}
      {webNew.map((w) => (
        <button type="button" key={'w' + w.code + w.name} className="ns-row" onClick={() => pick({ name: w.name, unit: w.unit, webImage: w.image })}>
          {w.image ? <img src={w.image} alt="" loading="lazy" /> : <span className="ns-emoji">📦</span>}
          <span className="ns-text"><b>{w.name}</b><small>🌐 {w.unit || 'pack'}{w.image ? ' · photo' : ''}</small></span>
        </button>
      ))}
      {webBusy && <small className="muted ns-more">🌐 Searching packs…</small>}
      <button type="button" className="ns-close" onClick={() => setClosed(true)}>✕ Close suggestions</button>
    </div>
  )
}

// Photo choices for a name (branded packs): tap one and it is saved to our storage.
export function PhotoStrip({ q, onPhoto }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState('')
  useEffect(() => {
    const ctl = new AbortController()
    setList(null)
    searchWeb(q, ctl.signal).then((l) => { if (!ctl.signal.aborted) setList(l.filter((x) => x.image)) })
    return () => ctl.abort()
  }, [q])
  async function use(x) {
    setBusy(x.image)
    const r = await importPhoto(x.image)
    setBusy('')
    if (r.error) return alert(r.error)
    onPhoto(r.url)
  }
  if (list === null) return <small className="muted">🔍 Finding photos…</small>
  if (!list.length) return <small className="muted">No photo found online — use 📷 to take one.</small>
  return (
    <div className="photo-strip">
      {list.map((x) => (
        <button type="button" key={x.image} onClick={() => use(x)} disabled={!!busy} title={x.name}>
          <img src={x.image} alt={x.name} loading="lazy" />
          {busy === x.image && <span>⏳</span>}
        </button>
      ))}
    </div>
  )
}


