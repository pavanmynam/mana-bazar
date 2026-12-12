// Fast, hang-free updates for the installed app (Add to Home Screen).
// An installed app stays open in the background for days, so it kept old code.
// Now it asks /version.json (never cached) when it comes back to the screen,
// on focus and every 5 minutes. When a new version is out:
// - away for 10+ minutes -> reload straight away (nothing is being typed);
// - otherwise -> a small "Update ready" bar; one tap reloads.
// Short trips away (camera, gallery, UPI app) never reload, so a photo or
// payment in progress is never lost.
import { useEffect, useState } from 'react'

/* global __BUILD_ID__ */
const CURRENT = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev'
const AWAY_RELOAD_MS = 10 * 60 * 1000
const POLL_MS = 5 * 60 * 1000

let newId = null
let hiddenAt = 0
const listeners = new Set()

async function check() {
  if (!import.meta.env.PROD || !navigator.onLine) return null
  try {
    const r = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' })
    if (!r.ok) return null
    const { id } = await r.json()
    if (id && id !== CURRENT) { newId = id; listeners.forEach((f) => f()) }
    return newId
  } catch { return null }
}

export function reloadToUpdate() {
  try { sessionStorage.setItem('mb_updated_to', newId || '') } catch { /* private mode */ }
  // Ask the service worker for a fresh copy too, then load the new app.
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {})
  window.location.reload()
}

export function setupUpdates() {
  if (!import.meta.env.PROD) return
  // A screen of the old app asking for a file of the old build that is gone: load the new one (once).
  window.addEventListener('vite:preloadError', (e) => {
    try {
      if (sessionStorage.getItem('mb_preload_reload')) return
      sessionStorage.setItem('mb_preload_reload', '1')
    } catch { /* private mode */ }
    e.preventDefault()
    window.location.reload()
  })
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
    const away = hiddenAt ? Date.now() - hiddenAt : 0
    hiddenAt = 0
    if (await check() && away >= AWAY_RELOAD_MS) reloadToUpdate()
  })
  window.addEventListener('focus', check)
  window.addEventListener('online', check)
  setInterval(() => { if (document.visibilityState === 'visible') check() }, POLL_MS)
  setTimeout(check, 15000)
}

// The small bar at the bottom: "🔄 Update ready — tap to update".
export function UpdateBar() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => listeners.delete(f) }, [])
  if (!newId) return null
  return (
    <button type="button" className="update-bar" onClick={reloadToUpdate}>
      🔄 <b>New update ready</b> · కొత్త అప్‌డేట్ — tap to update
    </button>
  )
}
