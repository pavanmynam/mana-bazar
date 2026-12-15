// Shop timings. hours = null (only the ON/OFF switch counts) or
// { days: [sun, mon, tue, wed, thu, fri, sat], breakFrom: '13:00', breakTo: '16:00' }
// Each day is ['07:00', '21:00'] or null (closed that day). The break is optional, same on every day.
// Close earlier than open = past midnight (18:00 – 02:00). Same open and close = 24 hours.
// Always Indian time. The same rules run on the server: public.shop_hours_open() in schema.sql.
export const DAYS = [['Sun', 'ఆదివారం'], ['Mon', 'సోమవారం'], ['Tue', 'మంగళవారం'], ['Wed', 'బుధవారం'], ['Thu', 'గురువారం'], ['Fri', 'శుక్రవారం'], ['Sat', 'శనివారం']]
export const WEEK = [1, 2, 3, 4, 5, 6, 0] // Monday first
const T = /^([01]\d|2[0-3]):[0-5]\d$/
const isT = (t) => T.test(t || '')
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const validHours = (h) => Array.isArray(h?.days) && h.days.length === 7 &&
  h.days.every((d) => d === null || (Array.isArray(d) && isT(d[0]) && isT(d[1])))

const IST = 5.5 * 3600 * 1000
function ist(at) {
  const d = new Date(at + IST)
  return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }
}

export function hoursOpen(h, at = Date.now()) {
  if (!validHours(h)) return true
  const { day, min } = ist(at)
  const today = h.days[day], before = h.days[(day + 6) % 7]
  let open = false
  if (today) {
    const o = mins(today[0]), c = mins(today[1])
    open = o === c || (o < c ? min >= o && min < c : min >= o)
  }
  // yesterday's shift that runs past midnight
  if (!open && before) open = mins(before[0]) > mins(before[1]) && min < mins(before[1])
  if (!open) return false
  if (isT(h.breakFrom) && isT(h.breakTo)) {
    const f = mins(h.breakFrom), t = mins(h.breakTo)
    if (f < t ? min >= f && min < t : f > t && (min >= f || min < t)) return false
  }
  return true
}

export function time12(t) {
  const m = mins(t), h = Math.floor(m / 60)
  return `${h % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`
}
const dayText = (d) => (!d ? 'Closed' : d[0] === d[1] ? '24 hours' : `${time12(d[0])} – ${time12(d[1])}`)
const breakText = (h) => (h.breakFrom && h.breakTo ? `break ${time12(h.breakFrom)} – ${time12(h.breakTo)}` : '')
// Whole week, equal days joined: "Mon–Fri 7 AM – 9 PM · Sat 7 AM – 2 PM · Sun Closed · break 1 PM – 4 PM"
export function hoursText(h) {
  if (!validHours(h)) return ''
  const parts = []
  for (const d of WEEK) {
    const text = dayText(h.days[d]), last = parts[parts.length - 1]
    if (last && last.text === text) last.to = d
    else parts.push({ from: d, to: d, text })
  }
  return [...parts.map((p) => (parts.length === 1 ? `Daily ${p.text}` : `${DAYS[p.from][0]}${p.to !== p.from ? '–' + DAYS[p.to][0] : ''} ${p.text}`)), breakText(h)].filter(Boolean).join(' · ')
}
// "Today 7 AM – 9 PM"
export function todayText(h, at = Date.now()) {
  if (!validHours(h)) return ''
  const d = h.days[ist(at).day]
  return [`Today ${dayText(d)}`, d && breakText(h)].filter(Boolean).join(' · ')
}
// When a closed shop opens next: "4 PM", "tomorrow 7 AM", "Mon 7 AM". '' when not known.
export function nextOpen(h, at = Date.now()) {
  if (!validHours(h) || hoursOpen(h, at)) return ''
  let t = Math.floor(at / 60000) * 60000
  for (let i = 0; i < 8 * 1440; i++) {
    t += 60000
    if (!hoursOpen(h, t)) continue
    const { day, min } = ist(t)
    const clock = time12(`${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`)
    const diff = Math.floor((t + IST) / 86400000) - Math.floor((at + IST) / 86400000)
    return diff === 0 ? clock : diff === 1 ? `tomorrow ${clock}` : `${DAYS[day][0]} ${clock}`
  }
  return ''
}
