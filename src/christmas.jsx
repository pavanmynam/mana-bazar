// December look for customers: Santa's sleigh flying over a snowy street, a tree with
// lights and a toy train full of Santas, plus a Santa hat on the logo.
// Turns itself on from 1 December and off after 31 December (India time).
// Only transform / opacity move, so it stays light on cheap phones; people who asked
// their phone for less motion get a still picture.
export const isChristmas = (at = Date.now()) => new Date(at + 5.5 * 3600000).getUTCMonth() === 11

const TEXT = {
  en: ['Merry Christmas!', 'From your local shops to your home'],
  te: ['క్రిస్మస్ శుభాకాంక్షలు!', 'మీ ఊరి షాపుల నుండి మీ ఇంటికే'],
  hi: ['क्रिसमस की शुभकामनाएँ!', 'आपकी पास की दुकानों से आपके घर तक'],
}
const STARS = [[18, 16], [52, 30], [88, 12], [128, 26], [166, 10], [204, 30], [236, 14], [330, 60], [346, 24], [20, 60], [150, 48], [258, 52]]
const SNOW = [[12, 0, 7], [44, 3, 9], [78, 1.5, 8], [112, 5, 10], [146, 2.2, 7.5], [180, 6, 9], [214, 0.8, 8.5], [248, 4, 7], [282, 2.8, 9.5], [316, 5.6, 8], [346, 1.2, 10]]
const LIGHTS = [[306, 102, '#FFC93C'], [315, 106, '#FF5D5D'], [297, 121, '#6BD49A'], [309, 125, '#FFC93C'], [322, 122, '#7CC7FF'], [289, 142, '#FF5D5D'], [302, 146, '#7CC7FF'], [317, 146, '#FFC93C'], [330, 142, '#6BD49A']]

// Head and shoulders, about 18 wide; 0,0 is the middle of the face.
function SantaHead({ x, y }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-9 14q0-9 9-9t9 9z" fill="#D8322F" />
      <circle r="6.4" fill="#F6C9A4" />
      <path d="M-6.6 0.6q0.4 9.6 6.6 9.6t6.6-9.6q-2.4 2.4-6.6 1.8-4.2 0.6-6.6-1.8z" fill="#fff" />
      <path d="M-6.4-2.6q1-8.6 7.4-8.4 6 0.6 8 6.6l-3.2-0.6-0.4 2.4z" fill="#D8322F" />
      <rect x="-7.4" y="-4.4" width="14.4" height="3.2" rx="1.6" fill="#fff" />
      <circle cx="9.2" cy="-3.8" r="2" fill="#fff" />
      <circle cx="-2.3" cy="0.4" r="0.8" fill="#33231a" /><circle cx="2.5" cy="0.4" r="0.8" fill="#33231a" />
      <circle cx="0.2" cy="2" r="1.1" fill="#E88F7A" />
    </g>
  )
}

function Reindeer({ x, y, red }) {
  return (
    <g transform={`translate(${x} ${y})`} fill="#A8703F" stroke="#A8703F" strokeLinecap="round">
      <ellipse cx="0" cy="0" rx="9" ry="4.6" stroke="none" />
      <path d="M6-2 11-9" strokeWidth="4" />
      <ellipse cx="13" cy="-10" rx="4.4" ry="2.8" stroke="none" />
      <path d="M-6 3-11 9M-3 4-6 11M5 3 11 7M7 2 14 4" strokeWidth="1.8" fill="none" />
      <path d="M10-12 8-18M8.9-15.4 5.6-17M12-12.4 12.6-18.4M12.3-15.6 15.4-17.4" stroke="#E2BE93" strokeWidth="1.2" fill="none" />
      <path d="M-8.6-2-11-4" stroke="#fff" strokeWidth="2" />
      <circle cx="17.2" cy="-9.6" r="1.5" fill={red ? '#FF4B4B' : '#4b2f1b'} stroke="none" />
    </g>
  )
}

function Sleigh() {
  return (
    <g>
      <path d="M22 13Q52 8 64 8M22 13Q70 17 94 6" stroke="#FFD98A" strokeWidth="0.9" fill="none" />
      <path d="M-33-9q8-9 15 0v14h-15z" fill="#8A5A34" /><path d="M-30-6q5 3 9 0" stroke="#FFC93C" strokeWidth="1.2" fill="none" />
      <SantaHead x={-2} y={-9} />
      <path d="M-36-4q2 22 18 22h28q14 0 14-15-4 5-10 4h-30q-12 0-20-11z" fill="#C62828" />
      <path d="M-30 4q6 6 14 6h28" stroke="#FFC93C" strokeWidth="1.5" fill="none" />
      <path d="M-32 24h48q12 0 11-9M-18 18v6M8 18v6" stroke="#FFC93C" strokeWidth="2" strokeLinecap="round" fill="none" />
      <Reindeer x={70} y={10} /><Reindeer x={98} y={7} red />
    </g>
  )
}

function Wheels({ xs }) {
  return xs.map((x) => <g key={x} transform={`translate(${x} 0)`}><circle r="4.2" fill="#2C1F6E" /><circle r="1.5" fill="#FFC93C" /></g>)
}
// The engine leads on the right; 0,0 is the rail line under its middle.
function Train() {
  return (
    <g>
      {[[-120, '#2E9E6B'], [-82, '#FFC93C'], [-44, '#2F86D6']].map(([x, color]) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <SantaHead x={0} y={-25} />
          <rect x="-16" y="-17" width="32" height="14" rx="3" fill={color} /><rect x="-16" y="-12" width="32" height="2.4" fill="#fff" opacity=".75" />
          <path d="M16-5h7" stroke="#E9E4FF" strokeWidth="2" />
          <Wheels xs={[-9, 9]} />
        </g>
      ))}
      <rect x="-18" y="-30" width="16" height="27" rx="2" fill="#C62828" /><rect x="-21" y="-33" width="22" height="4" rx="2" fill="#fff" />
      <rect x="-14.5" y="-25" width="9" height="8" rx="1.5" fill="#FFE9A8" />
      <rect x="-4" y="-19" width="25" height="16" rx="5" fill="#D8322F" /><path d="M10-19v-9M6.6-28.5h6.8" stroke="#2C1F6E" strokeWidth="4" />
      <circle cx="20.5" cy="-11" r="2.6" fill="#FFE9A8" /><path d="M19-3 27 1h-8z" fill="#FFC93C" />
      {[0, 1, 2].map((i) => <circle key={i} className="xm-puff" style={{ animationDelay: `${i * 0.7}s` }} cx="10" cy="-33" r="3.4" fill="#fff" />)}
      <Wheels xs={[-11, 1, 13]} />
    </g>
  )
}

export function ChristmasBanner({ lang }) {
  const [title, sub] = TEXT[lang] || TEXT.en
  return (
    <div className="xm-banner" role="img" aria-label={title}>
      <svg viewBox="0 0 360 200" aria-hidden="true">
        <defs>
          <linearGradient id="xm-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1A1250" /><stop offset=".6" stopColor="#3B2A8C" /><stop offset="1" stopColor="#7C62D6" /></linearGradient>
        </defs>
        <rect width="360" height="200" fill="url(#xm-sky)" />
        <circle cx="292" cy="38" r="20" fill="#FFF3CF" /><circle cx="286" cy="33" r="3" fill="#F3E0A9" /><circle cx="298" cy="44" r="4" fill="#F3E0A9" />
        {STARS.map(([x, y], i) => <circle key={i} className="xm-twinkle" style={{ animationDelay: `${(i % 5) * 0.5}s` }} cx={x} cy={y} r={i % 3 ? 1 : 1.5} fill="#fff" />)}
        <path d="M0 158q70-26 150-8t210-12v62H0z" fill="#CFC6F5" />
        <path d="M306 158h7v10h-7z" fill="#7A4B2A" />
        <path d="M309.5 84 329 114h-9l13 20h-9l14 25h-57l14-25h-9l13-20h-9z" fill="#1F8A5B" />
        <path d="M290 114q19 8 39 0M286 134q24 9 47 0" stroke="#BFF0D6" strokeWidth="1.4" fill="none" opacity=".8" />
        <path d="m309.5 74 2.7 6 6.5 0.6-4.9 4.3 1.5 6.4-5.8-3.4-5.8 3.4 1.5-6.4-4.9-4.3 6.5-0.600z" fill="#FFC93C" />
        {LIGHTS.map(([x, y, c], i) => <circle key={i} className="xm-twinkle" style={{ animationDelay: `${(i % 4) * 0.4}s` }} cx={x} cy={y} r="2.6" fill={c} />)}
        <path d="M0 172q90-12 180-4t180-4v36H0z" fill="#fff" />
        <path d="M0 190h360" stroke="#8B7BCB" strokeWidth="1.6" /><path d="M0 193.500h360" stroke="#B9AEE6" strokeWidth="3" strokeDasharray="3 8" />
        <g className="xm-fly"><g className="xm-bob"><Sleigh /></g></g>
        <g className="xm-train"><Train /></g>
        {SNOW.map(([x, d, s], i) => <circle key={i} className="xm-snow" style={{ animationDelay: `-${d}s`, animationDuration: `${s}s` }} cx={x} cy="-4" r={i % 3 ? 1.6 : 2.3} fill="#fff" />)}
      </svg>
      <div className="xm-text"><b>{title}</b><small>{sub}</small></div>
    </div>
  )
}

// The logo, with a Santa hat in December.
export function Logo() {
  const img = <img className="logo-img" src="/logo.png" alt="" width="38" height="38" />
  if (!isChristmas()) return img
  return (
    <span className="xm-logo">{img}
      <svg viewBox="0 0 40 28" aria-hidden="true"><path d="M5 22Q8 3 23 3q11 1 13 15l-6-4-1 8z" fill="#D8322F" /><rect x="2" y="19" width="30" height="7" rx="3.5" fill="#fff" /><circle cx="35.5" cy="19" r="4" fill="#fff" /></svg>
    </span>
  )
}
