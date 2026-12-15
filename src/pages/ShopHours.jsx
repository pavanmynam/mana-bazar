import { useState } from 'react'
import { updateShop } from '../store'
import { DAYS, WEEK, validHours, hoursText } from '../hours'

const START = ['07:00', '21:00']

// Shop timings: the owner (or the BDM) sets On / Off and open / close time for
// each day, Monday to Sunday, and an optional break. The shop then opens and
// closes by itself.
export default function ShopHours({ shop }) {
  const h = validHours(shop.hours) ? shop.hours : null
  const [on, setOn] = useState(!!h)
  // a day that is Off keeps its times here, so switching it On again brings them back
  const [days, setDays] = useState(DAYS.map((_, d) => { const t = h ? h.days[d] : START; return { on: !!t, open: (t || START)[0], close: (t || START)[1] } }))
  const [brk, setBrk] = useState({ on: !!h?.breakFrom, from: h?.breakFrom || '13:00', to: h?.breakTo || '16:00' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const setDay = (d, patch) => { setDays((l) => l.map((x, i) => (i === d ? { ...x, ...patch } : x))); setMsg('') }
  const value = { days: days.map((x) => (x.on ? [x.open, x.close] : null)), ...(brk.on ? { breakFrom: brk.from, breakTo: brk.to } : {}) }

  async function save() {
    if (on) {
      const bad = WEEK.find((d) => days[d].on && (!days[d].open || !days[d].close))
      if (bad !== undefined) return setMsg(`${DAYS[bad][0]}: open, close time pettandi`)
      if (!days.some((x) => x.on)) return setMsg('Anni rojulu Off lo unnayi. Kaneesam oka roju On cheyandi')
      if (brk.on && (!brk.from || !brk.to || brk.from === brk.to)) return setMsg('Break start, end time sariga pettandi')
    }
    setBusy(true)
    const err = await updateShop(shop.id, { hours: on ? value : null })
    setBusy(false)
    setMsg(err ? 'Save avvaledu, malli try cheyandi' : 'Saved ✓')
  }
  const toggle = (checked, onChange, label) => (
    <label className="switch-toggle sm">
      <input type="checkbox" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="slider" /><small>{checked ? 'On' : 'Off'}</small>
    </label>
  )
  return (
    <div className="card form">
      <div className="row"><h3>🕒 Shop timings · షాప్ టైమింగ్స్</h3>{toggle(on, (v) => { setOn(v); setMsg('') }, 'Shop timings')}</div>
      {on ? (
        <>
          <div className="hours-week">
            {WEEK.map((d) => (
              <div key={d} className={'hours-day' + (days[d].on ? '' : ' off')}>
                <span><b>{DAYS[d][0]}</b><small>{DAYS[d][1]}</small></span>
                {toggle(days[d].on, (v) => setDay(d, { on: v }), `${DAYS[d][0]} on or off`)}
                {days[d].on ? (
                  <span className="hours-times">
                    <input type="time" aria-label={`${DAYS[d][0]} open`} value={days[d].open} onChange={(e) => setDay(d, { open: e.target.value })} />
                    <i>–</i>
                    <input type="time" aria-label={`${DAYS[d][0]} close`} value={days[d].close} onChange={(e) => setDay(d, { close: e.target.value })} />
                  </span>
                ) : <span className="hours-times muted">Closed · సెలవు</span>}
              </div>
            ))}
          </div>
          <button type="button" className="btn sm" onClick={() => { setDays((l) => l.map((x) => ({ ...x, open: l[1].open, close: l[1].close }))); setMsg('') }}>📋 Monday time anni rojulaki pettu</button>
          <label className="check-row"><input type="checkbox" checked={brk.on} onChange={(e) => { setBrk({ ...brk, on: e.target.checked }); setMsg('') }} /> Afternoon break · మధ్యాహ్నం బ్రేక్</label>
          {brk.on && (
            <span className="hours-times">
              <input type="time" aria-label="Break from" value={brk.from} onChange={(e) => { setBrk({ ...brk, from: e.target.value }); setMsg('') }} />
              <i>–</i>
              <input type="time" aria-label="Break to" value={brk.to} onChange={(e) => { setBrk({ ...brk, to: e.target.value }); setMsg('') }} />
            </span>
          )}
          <div className="note hours-note">Customer ki: <b>{days.every((x) => !x.on || (x.open && x.close)) ? hoursText({ ...value, ...(brk.on && !(brk.from && brk.to) ? { breakFrom: '', breakTo: '' } : {}) }) : '—'}</b></div>
        </>
      ) : <small className="muted">Off unte, paina OPEN / CLOSED switch tho ne shop open, close avutundi.</small>}
      {msg && <div><small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small></div>}
      <button type="button" className="btn primary block" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save timings'}</button>
    </div>
  )
}
