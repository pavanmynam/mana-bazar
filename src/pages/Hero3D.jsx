// 3D welcome for people who open Mee Bazar as a website. The installed app
// (Add to Home Screen) keeps the plain, fast login.
// Pure CSS 3D (no libraries): a thick logo that sways, icons orbiting around
// it, and the whole scene tilting with the finger / mouse.
import { useRef, useState } from 'react'

const SCENES = {
  customer: { core: 'logo', icons: ['🛒', '🥛', '🍎', '💊', '🎂', '🥦', '👕', '📱', '🧴', '🍞'] },
  owner: { core: '🏪', icons: ['📦', '💰', '📈', '🧾', '🛍️', '📲', '⭐', '🚚'] },
  delivery: { core: '🛵', icons: ['📍', '💰', '⏱️', '📦', '🗺️', '⭐', '🏠', '⛽'] },
}

const PERKS = {
  customer: [['🏪', 'Local shops', 'మీ ఊరి షాపులు'], ['🚚', 'Home delivery', 'ఇంటికే డెలివరీ'], ['💵', 'Cash / UPI', 'సులభ చెల్లింపు']],
  owner: [['🆓', 'Free to join', 'ఉచితంగా చేరండి'], ['📲', 'Online orders', 'ఆన్‌లైన్ ఆర్డర్లు'], ['💰', 'Earnings report', 'రోజువారీ లెక్కలు']],
  delivery: [['🕒', 'Flexible time', 'మీకు నచ్చిన టైం'], ['💰', 'Pay per order', 'ప్రతి ఆర్డర్‌కు డబ్బు'], ['📍', 'Near your area', 'మీ ఏరియాలోనే']],
}

export default function Hero3D({ role, title, tagline }) {
  const scene = SCENES[role] || SCENES.customer
  const stage = useRef(null)
  const [tilt, setTilt] = useState({ x: -12, y: 0 })

  function move(e) {
    const r = stage.current.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    setTilt({ x: -12 - py * 24, y: px * 40 })
  }

  function toLogin() {
    document.querySelector('.auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="h3d">
      <div className="h3d-view" ref={stage} onPointerMove={move} onPointerLeave={() => setTilt({ x: -12, y: 0 })}>
        <div className="h3d-stage" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}>
          <div className="h3d-floor" />
          <div className="h3d-orbit">
            {scene.icons.map((ic, i) => (
              <span key={i} className="h3d-item" style={{ '--a': `${(360 / scene.icons.length) * i}deg` }}><i>{ic}</i></span>
            ))}
          </div>
          <div className="h3d-core">
            {Array.from({ length: 10 }, (_, k) => (
              scene.core === 'logo'
                ? <img key={k} src="/icons/icon-512.png" alt="" style={{ '--z': `${-k * 2}px`, '--dim': k ? 0.55 : 1 }} />
                : <b key={k} style={{ '--z': `${-k * 2}px`, '--dim': k ? 0.55 : 1 }}>{scene.core}</b>
            ))}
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
