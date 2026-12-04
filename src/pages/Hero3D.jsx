// 3D welcome for people who open Mee Bazar as a website. The installed app
// (Add to Home Screen) keeps the plain, fast login.
// Pure CSS 3D (no libraries): a small street of local shop fronts, a house,
// and a Mee Bazar rider driving from the shops to the house. The whole
// street tilts with the finger / mouse.
import { useRef, useState } from 'react'

const GROUND_Y = 70 // where the street sits (px below the stage centre)

// x = left edge from centre, w/h/d = width/height/depth, all in px.
const SHOPS = [
  { id: 'hub', x: -168, w: 66, h: 92, d: 44, wall: '#4A39A3', awning: ['#FFC93C', '#ffffff'], sign: 'Mee Bazar', logo: true },
  { id: 'kirana', x: -96, w: 52, h: 66, d: 40, wall: '#2f9e5b', awning: ['#e53935', '#ffffff'], sign: 'Kirana', icon: '🛒' },
  { id: 'medical', x: -38, w: 52, h: 72, d: 40, wall: '#1e88a8', awning: ['#ffffff', '#43c6e8'], sign: 'Medical', icon: '💊' },
  { id: 'bakery', x: 20, w: 52, h: 62, d: 40, wall: '#c2477a', awning: ['#ffd1e1', '#ffffff'], sign: 'Bakery', icon: '🎂' },
  { id: 'fresh', x: 78, w: 52, h: 58, d: 40, wall: '#e07b1f', awning: ['#6BD49A', '#ffffff'], sign: 'Fresh', icon: '🥦' },
]
const HOUSE = { x: 140, w: 34, h: 44, d: 34 }

const PERKS = {
  customer: [['🏪', 'Local shops', 'మీ ఊరి షాపులు'], ['🚚', 'Home delivery', 'ఇంటికే డెలివరీ'], ['💵', 'Cash / UPI', 'సులభ చెల్లింపు']],
  owner: [['🆓', 'Free to join', 'ఉచితంగా చేరండి'], ['📲', 'Online orders', 'ఆన్‌లైన్ ఆర్డర్లు'], ['💰', 'Earnings report', 'రోజువారీ లెక్కలు']],
  delivery: [['🕒', 'Flexible time', 'మీకు నచ్చిన టైం'], ['💰', 'Pay per order', 'ప్రతి ఆర్డర్‌కు డబ్బు'], ['📍', 'Near your area', 'మీ ఏరియాలోనే']],
}

// A box standing on the street: back face at z=0, front face at z=d.
function Box({ x, w, h, d, z = 0, wall, roof, children, className = '' }) {
  const style = { left: x, top: GROUND_Y - h, width: w, height: h, transform: `translateZ(${z}px)` }
  return (
    <div className={'st-box ' + className} style={style}>
      <div className="st-face st-front" style={{ width: w, height: h, transform: `translateZ(${d}px)`, background: wall }}>{children}</div>
      <div className="st-face st-top" style={{ width: w, height: d, background: roof || wall }} />
      <div className="st-face st-side" style={{ width: d, height: h, background: wall }} />
      <div className="st-face st-side st-right" style={{ width: d, height: h, left: w, background: wall }} />
    </div>
  )
}

export default function Hero3D({ role, title, tagline }) {
  const stage = useRef(null)
  const base = { x: -24, y: -16 }
  const [tilt, setTilt] = useState(base)

  function move(e) {
    const r = stage.current.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    setTilt({ x: base.x - py * 18, y: base.y + px * 36 })
  }

  function toLogin() {
    document.querySelector('.auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="h3d">
      <div className="st-sky" aria-hidden="true"><span>☁️</span><span>☁️</span><span>☀️</span></div>
      <div className="h3d-view" ref={stage} onPointerMove={move} onPointerLeave={() => setTilt(base)} aria-hidden="true">
        <div className="h3d-stage st-stage" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}>
          <div className="st-ground" style={{ top: GROUND_Y }}>
            <div className="st-pavement" />
            <div className="st-road"><i /></div>
          </div>

          {SHOPS.map((s) => (
            <Box key={s.id} {...s} roof={s.id === 'hub' ? '#2C1F6E' : '#55606e'}
              className={role === 'owner' && s.id === 'kirana' ? 'st-yours' : ''}>
              <div className="st-awning" style={{ background: `repeating-linear-gradient(90deg, ${s.awning[0]} 0 8px, ${s.awning[1]} 8px 16px)` }} />
              <div className="st-sign">{role === 'owner' && s.id === 'kirana' ? 'Your shop' : s.sign}</div>
              <div className="st-window">{s.logo ? <img src="/icons/icon-192.png" alt="" /> : s.icon}</div>
            </Box>
          ))}

          <Box {...HOUSE} z={8} wall="#f4e3c3" roof="#b5523b" className="st-house">
            <div className="st-door" />
          </Box>

          <div className="st-rider" style={{ top: GROUND_Y - 34 }}>
            <span className="st-parcel">📦</span>
            <span className="st-scooter">🛵</span>
          </div>
        </div>
      </div>

      <h1 className="h3d-title">{title}</h1>
      <p className="h3d-tag">{tagline}</p>

      <div className="h3d-perks">
        {(PERKS[role] || PERKS.customer).map(([ic, en, te]) => (
          <div key={en} className="h3d-perk"><span>{ic}</span><b>{en}</b><small>{te}</small></div>
        ))}
      </div>
      <button className="h3d-cta" onClick={toLogin}>{role === 'customer' ? 'Start shopping ↓' : 'Login / Register ↓'}</button>
    </div>
  )
}
