// Customer home, "our street" look: a shop front whose rolling shutter goes up and down
// and shows a new scene each time, drawn category tiles, a floating menu and line icons.
// Everything here is our own drawing. Only transform / opacity move, the timer stops when
// the shop front is off the screen, and people who switched animations off (Profile, or
// their phone) get an open shop front that stands still.
import { useEffect, useRef, useState } from 'react'
import { ChristmasBanner, isChristmas } from './christmas'
import { fxPrefs } from './fx'
import './bazar.css'

const still = () => {
  try { return !fxPrefs().motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

const TEXT = {
  en: { day: 'Your street, in one app', night: 'Evening shopping? We are here', hint: 'Search', picks: 'Around your street', shops: (n) => `${n} shop${n > 1 ? 's' : ''}` },
  te: { day: 'మన వీధి షాపులన్నీ ఒకే చోట', night: 'సాయంత్రం షాపింగ్? మేమున్నాం', hint: 'వెతకండి', picks: 'మన వీధిలో', shops: (n) => `${n} ${n > 1 ? 'షాపులు' : 'షాపు'}` },
  hi: { day: 'आपकी गली की दुकानें, एक ऐप में', night: 'शाम की खरीदारी? हम हैं ना', hint: 'खोजें', picks: 'आपकी गली में', shops: (n) => `${n} ${n > 1 ? 'दुकानें' : 'दुकान'}` },
}
const textOf = (lang) => TEXT[lang] || TEXT.en

/* ---------- the shutter and what is behind it ---------- */

function ShopFront({ x, sign, wall, stripe, children }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x="0" y="66" width="104" height="104" rx="3" fill={wall} />
      <rect x="6" y="71" width="92" height="17" rx="3" fill="#20144F" />
      <text x="52" y="83.500" textAnchor="middle" fontSize="10.5" className="bz-sign">{sign}</text>
      <rect x="8" y="106" width="88" height="64" fill="#FFE3A0" />
      <rect x="8" y="106" width="88" height="64" fill="url(#bz-glow)" />
      {children}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={i} d={`M${i * 13} 92h13v13a6.500 6.500 0 0 1-13 0z`} fill={i % 2 ? '#FFF8E8' : stripe} />)}
      <path d="M0 92h104" stroke="#20144F" strokeOpacity=".25" strokeWidth="2" />
    </g>
  )
}

function Scooter() {
  return (
    <g>
      <ellipse cx="0" cy="17" rx="32" ry="2.500" fill="#000" opacity=".2" />
      <rect x="-31" y="-20" width="22" height="19" rx="3" fill="#FFC93C" /><path d="M-26-11q6 6 12 0" stroke="#3B2A8C" strokeWidth="2.200" fill="none" strokeLinecap="round" />
      <path d="M-28 1h24q6 0 8 7h8L19-15" stroke="#F04E5E" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M-29 1q0-5 7-5h16l6 12h-25z" fill="#F04E5E" /><path d="M14-16h8" stroke="#20144F" strokeWidth="3" strokeLinecap="round" />
      <path d="M-5-4q-3-18 5-21 8 1 6 12l-2 8z" fill="#3B2A8C" /><path d="M2-20 17-14" stroke="#4F3DB0" strokeWidth="4.500" strokeLinecap="round" />
      <path d="M-3-4 9-3 8 8" stroke="#20144F" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="3" cy="-31" r="7" fill="#FFC93C" /><path d="M4-32h6.500q0 6-5 6z" fill="#E9B48C" />
      {[-21, 21].map((x) => <g key={x} transform={`translate(${x} 11)`}><circle r="6.500" fill="#20144F" /><circle r="2.500" fill="#fff" /></g>)}
    </g>
  )
}

function Street({ night, title }) {
  return (
    <div className="bz-scene">
      <svg viewBox="0 0 360 200" aria-hidden="true">
        <defs>
          <linearGradient id={night ? 'bz-n' : 'bz-d'} x1="0" y1="0" x2="0" y2="1">
            {night ? <><stop offset="0" stopColor="#120A3A" /><stop offset="1" stopColor="#6A3A9C" /></> : <><stop offset="0" stopColor="#FF9A5A" /><stop offset="1" stopColor="#FFE2A6" /></>}
          </linearGradient>
          <linearGradient id="bz-glow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFF6D8" /><stop offset="1" stopColor="#FFC45E" /></linearGradient>
        </defs>
        <rect width="360" height="200" fill={night ? 'url(#bz-n)' : 'url(#bz-d)'} />
        {night ? <path d="M20 24a13 13 0 1 0 12 18 11 11 0 0 1-12-18z" fill="#FFF0C2" /> : <circle cx="318" cy="36" r="17" fill="#FFF3C9" />}
        <path d="M0 98V70h24V56h30v18h26V50h34v22h30V58h40v14h28V48h30v26h32V60h34v12h52v26z" fill={night ? '#2B1A66' : '#F0A868'} opacity=".7" />
        <ShopFront x={12} sign="KIRANA" wall="#7C5CE0" stripe="#3B2A8C">
          {[122, 140].map((y) => <path key={y} d={`M12 ${y}h80`} stroke="#8A5A34" strokeWidth="3" />)}
          {[16, 28, 40, 54, 68, 80].map((x, i) => <rect key={x} x={x} y={i % 2 ? 110 : 112} width="8" height={i % 2 ? 11 : 9} rx="1.500" fill={['#E94F5F', '#2E9E6B', '#3B82C4', '#F2B705', '#7C5CE0', '#E9762B'][i]} />)}
          {[18, 34, 50, 66, 80].map((x, i) => <path key={x} d={`M${x} 139v-9q5-5 10 0v9z`} fill={['#F2B705', '#fff', '#E94F5F', '#2E9E6B', '#fff'][i]} />)}
          {[20, 46, 72].map((x, i) => <g key={x}><path d={`M${x - 8} 150h22l-3 20h-16z`} fill="#C99358" /><path d={`M${x - 8} 150q11-13 22 0z`} fill={['#FFF8E8', '#E94F5F', '#F2B705'][i]} /></g>)}
        </ShopFront>
        <ShopFront x={128} sign="BAKERY" wall="#F06A7B" stripe="#E94F5F">
          <path d="M12 136h80" stroke="#8A5A34" strokeWidth="3" />
          {[20, 46, 72].map((x, i) => <g key={x}><rect x={x} y="122" width="18" height="12" rx="2" fill={['#FFF8E8', '#7A4326', '#FFC2D1'][i]} /><path d={`M${x} 126q4.500 4 9 0t9 0v-4h-18z`} fill={['#E94F5F', '#fff', '#E94F5F'][i]} /><circle cx={x + 9} cy="119" r="2.600" fill="#E94F5F" /></g>)}
          <rect x="12" y="146" width="80" height="24" rx="3" fill="#FFF8E8" stroke="#D8A35C" strokeWidth="2" />
          {[20, 36, 52, 68].map((x) => <path key={x} d={`M${x} 164q0-9 7.500-9t7.500 9z`} fill="#D8893A" />)}
        </ShopFront>
        <ShopFront x={244} sign="PLANTS" wall="#2E9E6B" stripe="#1C7A50">
          {[[22, 1], [50, 1.250], [78, 1]].map(([x, k], i) => (
            <g key={x} transform={`translate(${x} 170) scale(${k})`}>
              <path d="M0-16q-14-4-12-18 12 2 12 18 0-18 12-20 2 14-12 20" fill="#2E9E6B" /><path d="M0-16q-5-12 0-24 5 12 0 24" fill="#49C088" />
              {i === 1 && <><circle cx="0" cy="-37" r="4" fill="#F06A7B" /><circle cx="0" cy="-37" r="1.500" fill="#FFC93C" /></>}
              <path d="M-9-16H9L6 0H-6z" fill="#C8643A" /><path d="M-10-18h20v4h-20z" fill="#DB7A4D" />
            </g>
          ))}
        </ShopFront>
        <path d="M0 58Q90 76 180 58T360 58" stroke="#20144F" strokeWidth="1.200" fill="none" />
        {[[22, 62], [58, 66], [94, 66.500], [130, 63.500], [166, 59.500], [202, 55.500], [238, 51.500], [274, 50], [310, 51], [342, 54.500]].map(([x, y], i) => <circle key={x} className="bz-bulb" style={{ animationDelay: `${(i % 3) * 0.45}s` }} cx={x} cy={y + 3} r="3" fill={['#FFC93C', '#FF7A85', '#8FF0C0'][i % 3]} />)}
        <rect y="170" width="360" height="30" fill={night ? '#31235F' : '#8D7AA8'} /><path d="M0 170h360" stroke="#fff" strokeOpacity=".5" strokeWidth="2" />
        <path d="M0 188h360" stroke="#FFE9A8" strokeWidth="1.600" strokeDasharray="16 12" opacity=".7" />
        <g className="bz-ride"><Scooter /></g>
      </svg>
      <b className="bz-title">{title}</b>
    </div>
  )
}

const OPEN_MS = 6500, CLOSED_MS = 1500
export function ShutterStage({ lang }) {
  const t = textOf(lang)
  const scenes = isChristmas()
    ? [<ChristmasBanner key="x" />, <Street key="n" night title={t.night} />, <Street key="d" title={t.day} />]
    : [<Street key="d" title={t.day} />, <Street key="n" night title={t.night} />]
  const [calm] = useState(still)
  const [open, setOpen] = useState(calm)
  const [n, setN] = useState(0)
  const [seen, setSeen] = useState(true)
  const ref = useRef(null)
  useEffect(() => {
    if (calm || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.2 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [calm])
  useEffect(() => {
    if (calm || !seen) return
    const id = setTimeout(() => {
      if (document.hidden) { setOpen(true); return }
      if (!open) setN((i) => i + 1)
      setOpen(!open)
    }, open ? OPEN_MS : CLOSED_MS)
    return () => clearTimeout(id)
  }, [open, n, seen, calm])
  return (
    <div className={'bz-stage' + (seen ? '' : ' off')} ref={ref}>
      <svg className="bz-awning" viewBox="0 0 360 34" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${i * 30} 0h30v19a15 13 0 0 1-30 0z`} fill={i % 2 ? '#FFF6E0' : '#FFC93C'} />)}
        <path d="M0 0h360v5H0z" fill="#20144F" opacity=".16" />
      </svg>
      <div className="bz-window">
        {scenes[(calm ? 0 : Math.max(0, n - 1)) % scenes.length]}
        {!calm && (
          <div className={'bz-shutter' + (open ? ' up' : '')} aria-hidden="true">
            <div className="bz-paint"><b>మీ బజార్</b><small>MEE BAZAR</small></div>
            <i className="bz-bar"><i /></i>
          </div>
        )}
      </div>
    </div>
  )
}

// Shop page: the shop's own shutter. Goes up once when the shop is open; a closed shop
// keeps it half down, so it is clear at a glance.
export function ShopShutter({ open, children }) {
  return <div className={'bz-cover' + (open ? '' : ' shut')}>{children}<i className="bz-slats" aria-hidden="true" /></div>
}

/* ---------- category tiles ---------- */

const ART = {
  bakery: <><ellipse cx="50" cy="83" rx="40" ry="6" fill="#000" opacity=".2" /><path d="M14 76h72l-5 7H19z" fill="#FFF6E0" /><path d="M20 48h60v28H20z" fill="#7A4326" /><path d="M20 58h60v5H20z" fill="#FFE3C2" /><path d="M18 48q0-14 32-14t32 14v5q-5 8-10 0-5 9-11 0-5 7-11 0-6 9-11 0-5 6-11 0-5 7-10 0z" fill="#FFF8EE" /><circle cx="50" cy="31" r="6" fill="#E94F5F" /><path d="M50 26q1-8 8-9" stroke="#2E9E6B" strokeWidth="2.500" fill="none" /><circle cx="34" cy="40" r="2.500" fill="#FFC93C" /><circle cx="66" cy="40" r="2.500" fill="#2E9E6B" /></>,
  toys: <><ellipse cx="50" cy="86" rx="32" ry="5" fill="#000" opacity=".2" /><circle cx="32" cy="24" r="10" fill="#B9763F" /><circle cx="68" cy="24" r="10" fill="#B9763F" /><circle cx="32" cy="24" r="5" fill="#F0C79A" /><circle cx="68" cy="24" r="5" fill="#F0C79A" /><ellipse cx="50" cy="66" rx="23" ry="20" fill="#B9763F" /><ellipse cx="50" cy="69" rx="13" ry="12" fill="#F0C79A" /><circle cx="50" cy="36" r="22" fill="#CB8A50" /><ellipse cx="50" cy="43" rx="10" ry="8" fill="#FBE3C6" /><circle cx="42" cy="33" r="2.600" fill="#2B1A12" /><circle cx="58" cy="33" r="2.600" fill="#2B1A12" /><ellipse cx="50" cy="39" rx="3.500" ry="2.500" fill="#2B1A12" /><path d="M45 45q5 4 10 0" stroke="#2B1A12" strokeWidth="1.800" fill="none" /><path d="m50 58-11-6v12zm0 0 11-6v12z" fill="#E94F5F" /><ellipse cx="33" cy="82" rx="9" ry="6" fill="#CB8A50" /><ellipse cx="67" cy="82" rx="9" ry="6" fill="#CB8A50" /></>,
  nursery: <><ellipse cx="50" cy="88" rx="28" ry="4" fill="#000" opacity=".2" /><path d="M50 60Q16 56 18 24q30 4 32 36z" fill="#2E9E6B" /><path d="M50 60q34-6 34-36-32 4-34 36z" fill="#37B27A" /><path d="M50 60Q36 34 50 8q14 26 0 52z" fill="#5AD29A" /><path d="M50 58V18M48 56 26 32M52 56 75 32" stroke="#1C7A50" strokeWidth="1.600" /><path d="M31 60h38l-5 27H36z" fill="#C8643A" /><path d="M28 56h44v9H28z" fill="#E08656" /></>,
  fruits: <><ellipse cx="50" cy="87" rx="38" ry="5" fill="#000" opacity=".2" /><circle cx="36" cy="42" r="15" fill="#E94F5F" /><path d="M36 28q1-8 8-10" stroke="#1C7A50" strokeWidth="3" fill="none" /><circle cx="62" cy="44" r="14" fill="#FF9A3C" /><path d="M52 38q12-26 34-20-10 4-16 24z" fill="#FFD24A" /><circle cx="49" cy="52" r="10" fill="#7C5CE0" /><path d="M12 52h76l-9 34H21z" fill="#C99358" /><path d="M10 49h80v8H10z" fill="#DDAE74" /><path d="M18 66h64M22 76h56M36 57l3 29M64 57l-3 29" stroke="#9A6A36" strokeWidth="2" /></>,
  footwear: <><ellipse cx="50" cy="80" rx="42" ry="5" fill="#000" opacity=".2" /><path d="M10 40q12 8 24-2l6-6q12 20 36 24 14 2 14 14H10z" fill="#4F8DF0" /><path d="M10 40q12 8 24-2l3-3q4 10 10 15Q30 62 10 58z" fill="#2C62C4" /><path d="M8 68h83q1 9-7 9H14q-6 0-6-9z" fill="#FFF8EE" /><path d="m42 45 8-5m-2 11 8-5m0 9 7-5" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></>,
  medical: <><ellipse cx="50" cy="87" rx="34" ry="5" fill="#000" opacity=".2" /><rect x="22" y="30" width="36" height="55" rx="7" fill="#FFF8EE" /><rect x="26" y="15" width="28" height="14" rx="4" fill="#E94F5F" /><rect x="22" y="44" width="36" height="26" fill="#37B27A" /><path d="M40 48v18M31 57h18" stroke="#fff" strokeWidth="6" /><g transform="rotate(35 72 68)"><rect x="62" y="48" width="18" height="38" rx="9" fill="#FFC93C" /><path d="M62 67h18v10a9 9 0 0 1-18 0z" fill="#E94F5F" /></g></>,
  grocery: <><ellipse cx="50" cy="87" rx="36" ry="5" fill="#000" opacity=".2" /><path d="M22 30h30v30H22z" fill="#FFF8EE" /><path d="M22 38h30v11H22z" fill="#E94F5F" /><path d="M56 26q0-8 7-8t7 8v34H56z" fill="#FFC93C" /><path d="M59 12h8v7h-8z" fill="#1C7A50" /><path d="M72 60V34q10 2 10 12v14z" fill="#5AD29A" /><path d="M12 54h76l-8 32H20z" fill="#7C5CE0" /><path d="M12 54h76l-2 8H14z" fill="#9B80EE" /><path d="M36 69q14 12 28 0" stroke="#FFC93C" strokeWidth="5" strokeLinecap="round" fill="none" /></>,
  aquarium: <><ellipse cx="50" cy="88" rx="32" ry="4" fill="#000" opacity=".2" /><path d="M28 18h44q22 18 15 45-5 22-20 24H33Q18 85 13 63 6 36 28 18z" fill="#BDEBFF" opacity=".5" /><path d="M14 40q18-8 36 0t36 0q3 12 0 24-5 21-19 23H33Q19 85 14 64q-3-12 0-24z" fill="#3FB6EC" opacity=".8" /><path d="M34 60q14-17 30 0-16 17-30 0z" fill="#FF8A3C" /><path d="m62 60 14-10v20z" fill="#FF8A3C" /><path d="M46 52q5 8 0 16" stroke="#fff" strokeWidth="3" fill="none" /><circle cx="40" cy="58" r="2" fill="#20144F" /><path d="M72 84q-6-12 0-22" stroke="#1C7A50" strokeWidth="4" fill="none" strokeLinecap="round" /><circle cx="30" cy="48" r="2.500" fill="#fff" /><path d="M26 18h48" stroke="#E6F8FF" strokeWidth="5" strokeLinecap="round" /></>,
}
// In this order, but kinds of shops that really are near the customer come first.
const ORDER = isChristmas() ? ['bakery', 'toys', 'nursery', 'fruits', 'grocery', 'footwear', 'medical', 'aquarium'] : ['grocery', 'fruits', 'bakery', 'medical', 'nursery', 'footwear', 'toys', 'aquarium']

export function PickTiles({ categories, shops, lang, label, onPick }) {
  const t = textOf(lang)
  const count = {}
  for (const s of shops) count[s.category] = (count[s.category] || 0) + 1
  const picks = ORDER.filter((id) => categories.some((c) => c.id === id))
    .sort((a, b) => (count[b] ? 1 : 0) - (count[a] ? 1 : 0)).slice(0, 5)
  if (picks.length < 5) return null
  return (
    <div className="bz-tiles" role="group" aria-label={t.picks}>
      {picks.map((id) => (
        <button key={id} className="bz-tile" onClick={() => onPick(id)}>
          <b>{label(categories.find((c) => c.id === id), lang)}</b>
          {count[id] > 0 && <small>{t.shops(count[id])}</small>}
          <svg viewBox="0 0 100 92" aria-hidden="true">{ART[id]}</svg>
        </button>
      ))}
    </div>
  )
}

/* ---------- search words that change by themselves ---------- */
const WORDS = {
  en: ['rice', 'milk', 'plum cake', 'medicines', 'plants', 'shoes'],
  te: ['బియ్యం', 'పాలు', 'కేక్', 'మందులు', 'మొక్కలు', 'చెప్పులు'],
  hi: ['चावल', 'दूध', 'केक', 'दवा', 'पौधे', 'जूते'],
}
export function SearchHint({ lang }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (still()) return
    const id = setInterval(() => { if (!document.hidden) setI((x) => x + 1) }, 2600)
    return () => clearInterval(id)
  }, [])
  const words = WORDS[lang] || WORDS.en
  return <span className="bz-hint" aria-hidden="true">{textOf(lang).hint} <b key={i}>“{words[i % words.length]}”</b></span>
}

/* ---------- menu icons ---------- */
const Line = ({ children }) => <svg className="bz-ico" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
export const NAV_ICON = {
  home: <Line><path d="M3.500 9.500 5 4h14l1.500 5.500a2.800 2.800 0 0 1-5.600 0 2.900 2.900 0 0 1-5.800 0 2.800 2.800 0 0 1-5.600 0zM5 12.500V20h14v-7.500M10 20v-5h4v5" /></Line>,
  cart: <Line><path d="M4 10h16l-1.700 9a1.500 1.500 0 0 1-1.500 1.200H7.200A1.500 1.500 0 0 1 5.700 19zM8 10l3-6M16 10l-3-6M9.300 14.500q2.700 2.500 5.400 0" /></Line>,
  orders: <Line><path d="M4 8l8-4 8 4v8.500l-8 4-8-4zM4 8l8 4 8-4M12 12v8.500M8 6l8 4" /></Line>,
  account: <Line><rect x="3.500" y="6" width="17" height="13" rx="3" /><path d="M3.500 10h17M7.500 15h4" /></Line>,
  profile: <Line><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500q0-7 7.500-7t7.500 7" /></Line>,
}
