// The smiling Mee Bazar basket filling up as items go into the cart. Original drawing.
// More different items = more goods in the basket; from 5 it is full.
const GOODS = [
  // milk carton
  <g key="milk" transform="translate(62 14)"><path d="M0 16 5 6h16l5 10v48H0z" fill="#fff" /><path d="M5 6V0h16v6z" fill="#3F7BE8" /><path d="M0 34h26v18H0z" fill="#3F7BE8" /><path d="M0 16 5 6h16l5 10z" fill="#D8E4FB" /><circle cx="13" cy="43" r="5" fill="#fff" /></g>,
  // bananas
  <g key="banana" transform="translate(104 24)"><path d="M6 2q-12 26 4 50l8-4Q6 26 12 4z" fill="#FFD84D" /><path d="M10 2q-4 28 14 48l8-6Q14 26 16 3z" fill="#FFC62B" /><path d="M6 3 9-4h5l3 7z" fill="#7A5A1E" /></g>,
  // leafy greens
  <g key="greens" transform="translate(30 16)"><path d="M16 58Q-6 40 2 22 4 8 14 14 18-4 28 10q12-2 8 14 6 18-12 34z" fill="#35B877" /><path d="M20 58Q16 36 18 18M20 46 8 30M21 44l11-14" stroke="#1F8A5B" strokeWidth="2.2" fill="none" strokeLinecap="round" /></g>,
  // tomato
  <g key="tomato" transform="translate(88 54)"><circle r="14" fill="#EF4B3F" /><path d="M-8-5q3-6 9-6" stroke="#FF9C8F" strokeWidth="3" fill="none" strokeLinecap="round" /><path d="M0-12-7-15M0-12 7-15M0-12v-6M0-12-5-9M0-12 5-9" stroke="#2E9E6B" strokeWidth="2.6" strokeLinecap="round" /></g>,
  // carrots
  <g key="carrot" transform="translate(124 34) rotate(24)"><path d="M0 0q8-5 16 0l-5 42q-3 5-6 0z" fill="#FF8B2E" /><path d="M2 10h7M8 18h6M3 26h6" stroke="#DB6A12" strokeWidth="2" strokeLinecap="round" /><path d="M8-1Q0-10 3-16M8-1V-19M8-1q8-9 5-15" stroke="#35B877" strokeWidth="3.4" fill="none" strokeLinecap="round" /></g>,
  // bread
  <g key="bread" transform="translate(14 40) rotate(-14)"><path d="M0 8Q0-4 14-4t14 12q0 5-4 6v26H4V14Q0 13 0 8z" fill="#D98A3D" /><path d="M4 8q0-8 10-8t10 8q0 3-3 4v24H7V12Q4 11 4 8z" fill="#F7CF94" /></g>,
]
const SHOWN = [[0], [0, 3], [0, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3, 4, 5]]

export function FullCart({ kinds, count, total }) {
  const full = kinds >= 5
  return (
    <div className={'full-cart' + (full ? ' full' : '')}>
      <svg viewBox="0 0 160 134" aria-hidden="true">
        <ellipse cx="80" cy="128" rx="56" ry="5" fill="#1B2270" opacity=".16" />
        {SHOWN[Math.min(kinds, 5) - 1].map((i) => <g key={i} className="fc-good" style={{ animationDelay: `${i * 70}ms` }}>{GOODS[i]}</g>)}
        <path d="M18 68h124a5 5 0 0 1 4.9 6.200l-11 44a10 10 0 0 1-9.7 7.800H33.800a10 10 0 0 1-9.7-7.800l-11-44A5 5 0 0 1 18 68z" fill="#FFBE1A" />
        <path d="M18 68h124a5 5 0 0 1 4.9 6.200l-1.7 6.800H14.800l-1.7-6.800A5 5 0 0 1 18 68z" fill="#FFD45C" />
        <path d="M34 88l4 28M126 88l-4 28" stroke="#E8A200" strokeWidth="3" strokeLinecap="round" opacity=".55" />
        <circle cx="62" cy="94" r="4.2" fill="#3B2A8C" /><circle cx="98" cy="94" r="4.2" fill="#3B2A8C" />
        <path d="M62 105q18 15 36 0" fill="none" stroke="#3B2A8C" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <div><b>{full ? 'Your basket is full!' : 'Your basket is filling up'}</b><span>{count} item{count > 1 ? 's' : ''} · {total}</span></div>
    </div>
  )
}
