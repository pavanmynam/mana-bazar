import { useState } from 'react'
import { updateShop } from '../store'
import { DAYS, validHours, hoursText } from '../hours'

// Shop timings: the owner (or the BDM) sets open / close time, an afternoon
// break and weekly holidays. The shop then opens and closes by itself.
export default function ShopHours({ shop }) {
  const h = shop.hours
  const [on, setOn] = useState(validHours(h))
  const [f, setF] = useState({ open: h?.open || '07:00', close: h?.close || '21:00', hasBreak: !!h?.breakFrom, breakFrom: h?.breakFrom || '13:00', breakTo: h?.breakTo || '16:00', off: h?.off || [] })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setMsg('') }
  const value = { open: f.open, close: f.close, ...(f.hasBreak ? { breakFrom: f.breakFrom, breakTo: f.breakTo } : {}), off: [...f.off].sort() }
  async function save() {
    if (on && (!validHours(value) || (f.hasBreak && (!f.breakFrom || !f.breakTo)))) return setMsg('Anni times pettandi')
    if (on && f.hasBreak && f.breakFrom === f.breakTo) return setMsg('Break start, end time okate unnayi')
    if (on && f.off.length === 7) return setMsg('7 days holiday pettaru. Kaneesam oka roju open undali')
    setBusy(true)
    const err = await updateShop(shop.id, { hours: on ? value : null })
    setBusy(false)
    setMsg(err ? 'Save avvaledu, malli try cheyandi' : 'Saved ✓')
  }
  return (
    <div className="card form">
      <h3>🕒 Shop timings · షాప్ టైమింగ్స్</h3>
      <label className="check-row"><input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); setMsg('') }} />
        Open and close by time · టైమ్ ప్రకారం తానే ఓపెన్, క్లోజ్ అవ్వాలి</label>
      {on ? (
        <>
          <div className="hours-row">
            <label>Open · తెరిచే టైమ్<input type="time" value={f.open} onChange={(e) => set({ open: e.target.value })} /></label>
            <label>Close · మూసే టైమ్<input type="time" value={f.close} onChange={(e) => set({ close: e.target.value })} /></label>
          </div>
          <label className="check-row"><input type="checkbox" checked={f.hasBreak} onChange={(e) => set({ hasBreak: e.target.checked })} /> Afternoon break · మధ్యాహ్నం బ్రేక్</label>
          {f.hasBreak && (
            <div className="hours-row">
              <label>Break from<input type="time" value={f.breakFrom} onChange={(e) => set({ breakFrom: e.target.value })} /></label>
              <label>Break to<input type="time" value={f.breakTo} onChange={(e) => set({ breakTo: e.target.value })} /></label>
            </div>
          )}
          <small>Weekly holiday (tap) · వారం సెలవు</small>
          <div className="chips">
            {DAYS.map(([en, te], d) => (
              <button type="button" key={en} aria-pressed={f.off.includes(d)} className={f.off.includes(d) ? 'active' : ''}
                onClick={() => set({ off: f.off.includes(d) ? f.off.filter((x) => x !== d) : [...f.off, d] })}>{en} · {te}</button>
            ))}
          </div>
          <div className="note" style={{ margin: '10px 0' }}>Customer ki: <b>{hoursText(value) || '—'}</b></div>
        </>
      ) : <small className="muted">Off unte, paina OPEN / CLOSED switch tho ne shop open, close avutundi.</small>}
      {msg && <div><small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small></div>}
      <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save timings'}</button>
    </div>
  )
}
