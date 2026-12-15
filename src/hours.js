// Shop timings. hours = null (only the ON/OFF switch counts) or
// { open: '07:00', close: '21:00', breakFrom: '13:00', breakTo: '16:00', off: [0] }  (0 = Sunday)
// Close earlier than open = past midnight (18:00 – 02:00). Same open and close = 24 hours.
// Always Indian time. The same rules run on the server: public.shop_hours_open() in schema.sql.
export const DAYS = [['Sun', 'ఆది'], ['Mon', 'సోమ'], ['Tue', 'మంగళ'], ['Wed', 'బుధ'], ['Thu', 'గురు'], ['Fri', 'శుక్ర'], ['Sat', 'శని']]
const T = /^([01]\d|2[0-3]):[0-5]\d$/
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const validHours = (h) => !!h && T.test(h.open || '') && T.test(h.close || '')

function ist(at) {
  const d = new Date(at + 5.5 * 3600 * 1000)
  return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }
}
const inRange = (m, from, to) => (from < to ? m >= from && m < to : from > to ? m >= from || m < to : false)

export function hoursOpen(h, at = Date.now()) {
  if (!validHours(h)) return true
  const { day, min } = ist(at)
  const o = mins(h.open), c = mins(h.close)
  // after midnight the shop is still on yesterday's working day
  const workDay = o > c && min < c ? (day + 6) % 7 : day
  if ((h.off || []).includes(workDay)) return false
  if (o !== c && !inRange(min, o, c)) return false
  return !(T.test(h.breakFrom || '') && T.test(h.breakTo || '') && inRange(min, mins(h.breakFrom), mins(h.breakTo)))
}

export function time12(t) {
  const m = mins(t), h = Math.floor(m / 60)
  return `${h % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`
}
// "7 AM – 9 PM · break 1 PM – 4 PM · Sun holiday"
export function hoursText(h) {
  if (!validHours(h)) return ''
  return [h.open === h.close ? 'Open 24 hours' : `${time12(h.open)} – ${time12(h.close)}`,
    h.breakFrom && h.breakTo && `break ${time12(h.breakFrom)} – ${time12(h.breakTo)}`,
    h.off?.length && `${h.off.map((d) => DAYS[d][0]).join(', ')} holiday`].filter(Boolean).join(' · ')
}
// When a closed shop opens next: "4 PM", "tomorrow 7 AM", "Mon 7 AM". '' when not known.
export function nextOpen(h, at = Date.now()) {
  if (!validHours(h) || hoursOpen(h, at)) return ''
  const start = Math.ceil(at / 300000) * 300000
  const today = ist(at).day
  for (let t = start, i = 0; i <= 8 * 288; i++, t += 300000) {
    if (!hoursOpen(h, t)) continue
    const { day, min } = ist(t)
    const clock = time12(`${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`)
    const diff = Math.floor((t + 5.5 * 3600000) / 86400000) - Math.floor((at + 5.5 * 3600000) / 86400000)
    return diff === 0 && day === today ? clock : diff === 1 ? `tomorrow ${clock}` : `${DAYS[day][0]} ${clock}`
  }
  return ''
}
