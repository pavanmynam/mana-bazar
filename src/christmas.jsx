// December look for customers: Santa's sleigh flying over a snowy street, a tree with
// lights and a toy train full of Santas (both carry the Mee Bazar name), plus a Santa hat on the logo.
// Turns itself on from 1 December and off after 31 December (India time).
// Only transform / opacity move, so it stays light on cheap phones; people who asked
// their phone for less motion get a still picture.
export const isChristmas = (at = Date.now()) => new Date(at + 5.5 * 3600000).getUTCMonth() === 11

// English only, in every app language (owner's choice).
const TITLE = 'Merry Christmas!'
const SUB = 'From your local shops to your home'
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

// The cloth Santa pulls behind the sleigh.
function NameFlag() {
  return (
    <g className="xm-flag">
      <path d="M-8 2-44-6M-34 12-44 10" stroke="#FFE9A8" strokeWidth="1" />
      <path d="M-44-8q-14-5-28 0t-28 0-28 0l7 9-7 10q14 5 28 0t28 0 28 0z" fill="#FFC93C" />
      <path d="M-44-5.5q-14-5-28 0t-28 0-24 0M-44 8.5q-14-5-28 0t-28 0-24 0" stroke="#fff" strokeWidth="1" fill="none" opacity=".8" />
      <text x="-83" y="5.5" textAnchor="middle" className="xm-name" fontSize="12">MEE BAZAR</text>
    </g>
  )
}

function Sleigh({ flag }) {
  return (
    <g>
      {flag && <NameFlag />}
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
      {[[-117, 40, 'MEE', [0], '#2E9E6B', '#fff'], [-56, 66, 'BAZAR', [-16, 16], '#FFC93C', '#2C1F6E']].map(([x, w, word, santas, color, ink]) => (
        <g key={word} transform={`translate(${x} 0)`}>
          {santas.map((sx) => <SantaHead key={sx} x={sx} y={-28} />)}
          <path d={`M${w / 2}-5h9`} stroke="#8B7BCB" strokeWidth="2" />
          <rect x={-w / 2} y="-20" width={w} height="17" rx="3.5" fill={color} />
          <rect x={-w / 2 + 1.5} y="-18.5" width={w - 3} height="14" rx="2.5" fill="none" stroke="#fff" strokeWidth=".8" opacity=".8" />
          <text y="-6.8" textAnchor="middle" className="xm-name" fontSize="13" style={{ fill: ink }}>{word}</text>
          <Wheels xs={[-w / 2 + 8, w / 2 - 8]} />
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

export function ChristmasBanner() {
  return (
    <div className="xm-banner" role="img" aria-label={TITLE}>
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
        <g className="xm-fly"><g className="xm-bob"><Sleigh flag /></g></g>
        <g className="xm-train"><Train /></g>
        {SNOW.map(([x, d, s], i) => <circle key={i} className="xm-snow" style={{ animationDelay: `-${d}s`, animationDuration: `${s}s` }} cx={x} cy="-4" r={i % 3 ? 1.6 : 2.3} fill="#fff" />)}
      </svg>
      <div className="xm-text"><b>{TITLE}</b><small>{SUB}</small></div>
    </div>
  )
}

// The Mee Bazar mark for the top bar (the smiling basket on a white tile), drawn here so
// it is sharp at any size. In December it wears a Santa hat.
// Shop owner, rider and admin have their own logos (also their phone icons, see /public/icons).
export const ROLE_LOGO = { owner: '/icons/partner.svg', delivery: '/icons/rider.svg', admin: '/icons/admin.svg', sales: '/icons/bdm.svg' }

export function Logo({ role }) {
  return (
    <span className="mb-logo" aria-hidden="true">
      {ROLE_LOGO[role] ? <img className="mb-mark" src={ROLE_LOGO[role]} alt="" /> : <svg className="mb-mark" viewBox="0 0 48 48">
        <rect x=".75" y=".75" width="46.5" height="46.5" rx="13.5" fill="#fff" stroke="#E4E0F7" strokeWidth="1.5" />
        <path d="M15.5 22Q24 6.5 32.5 22" fill="none" stroke="#3B2A8C" strokeWidth="3" strokeLinecap="round" />
        <path d="M27 10.8c2.6-3.8 7.2-3.6 8.6-3-0.2 3.6-4 6.400-8.6 3z" fill="#35B877" />
        <path d="M8.8 21h30.400a1.6 1.6 0 0 1 1.55 2l-3.3 14.2a3.6 3.6 0 0 1-3.5 2.8h-19.9a3.6 3.6 0 0 1-3.5-2.8l-3.3-14.2a1.6 1.6 0 0 1 1.55-2z" fill="#FFBE1A" />
        <path d="M8.8 21h30.400a1.6 1.6 0 0 1 1.55 2l-0.5 2.2h-32.5l-0.5-2.2a1.6 1.6 0 0 1 1.55-2z" fill="#FFD45C" />
        <path d="M17.5 30q6.5 6 13 0" fill="none" stroke="#3B2A8C" strokeWidth="3" strokeLinecap="round" />
      </svg>}
      {isChristmas() && <svg className="mb-hat" viewBox="0 0 40 28"><path d="M5 22Q8 3 23 3q11 1 13 15l-6-4-1 8z" fill="#D8322F" /><rect x="2" y="19" width="30" height="7" rx="3.5" fill="#fff" stroke="#E4E0F7" strokeWidth=".6" /><circle cx="35.5" cy="19" r="4" fill="#fff" stroke="#E4E0F7" strokeWidth=".6" /></svg>}
    </span>
  )
}

// Soft winter background behind the categories and shops: pale icy sky, a few slow
// flakes, a line of faint pines at the bottom and now and then Santa passing far away.
// It sits behind everything and never takes a tap.
const FLAKES = [[3, 0, 15, 12], [12, 7, 19, 17], [22, 3, 16, 10], [33, 11, 21, 14], [44, 5, 17, 11], [54, 14, 20, 18], [65, 1, 18, 11], [76, 9, 15, 15], [86, 4, 21, 11], [95, 12, 17, 16]]
export function ChristmasSky() {
  return (
    <>
    <div className="xm-sky" aria-hidden="true">
      <svg className="xm-pines" viewBox="0 0 400 90" preserveAspectRatio="xMidYMax slice">
        <path d="M0 60q100-26 200-8t200-10v48H0z" fill="#E3E8FA" />
        {[[26, 58, 1], [58, 62, 0.7], [128, 54, 0.8], [286, 56, 0.75], [336, 52, 1.05], [374, 56, 0.7]].map(([x, y, k]) => (
          <path key={x} transform={`translate(${x} ${y}) scale(${k})`} d="M0-46 12-26H6L16-9H8L19 8H-19L-8-9h-8L-6-26h-6z" fill="#CBD9EC" />
        ))}
        <path d="M0 74q120-16 220-4t180-6v26H0z" fill="#F3F6FF" />
      </svg>
      <svg className="xm-far" viewBox="-40 -24 160 52"><g opacity=".24"><Sleigh /></g></svg>
    </div>
    {/* The cards cover most of the sky, so the few flakes drift softly in front of them. */}
    <ChristmasFlakes />
    </>
  )
}
export function ChristmasFlakes() {
  return (
    <div className="xm-flakes" aria-hidden="true">
      {FLAKES.map(([x, d, s, z]) => (
        <svg key={x} viewBox="-10 -10 20 20" style={{ left: `${x}%`, width: z, height: z, animationDelay: `-${d}s`, animationDuration: `${s}s` }}>
          {[0, 60, 120].map((r) => <path key={r} transform={`rotate(${r})`} d="M0-9V9M-3-7 0-4 3-7M-3 7 0 4 3 7" />)}
        </svg>
      ))}
    </div>
  )
}
// Website: Santa with the Mee Bazar flag crosses the top of the first screen.
export function ChristmasSleigh() {
  return <svg className="ws-sleigh" viewBox="-125 -30 250 62" aria-hidden="true"><g className="xm-bob"><Sleigh flag /></g></svg>
}
