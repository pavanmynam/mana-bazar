// "Install app" (Add to Home Screen) for every login: customer, shop owner,
// rider and admin. Each is its own app on the phone (see the manifests in
// /public and the script in index.html), opening straight to its own login.
import { useEffect, useState } from 'react'
import { ROLE_LOGO } from './christmas'
import { isNativeApp } from './platform'
import { roleFromPath } from './pages/Auth'

let installed = false // just installed from this page
let deferred = null // Android/Chrome install prompt, kept until the user taps Install
const listeners = new Set()
const notify = () => listeners.forEach((f) => f())

// A phone that blocks cookies / site data throws on every read: that must never stop the app.
const hiddenUntil = (key) => { try { return Number(localStorage.getItem(key) || 0) } catch { return 0 } }
const markInstalled = () => { try { localStorage.setItem(`mb_installed_${roleFromPath()}`, '1') } catch { /* private mode */ } }

// Shows the browser's own install question. true = the person said yes.
export async function installNow() {
  if (!deferred) return false
  const e = deferred
  deferred = null
  e.prompt()
  const { outcome } = await e.userChoice.catch(() => ({}))
  if (outcome === 'accepted') { installed = true; markInstalled() }
  notify()
  return outcome === 'accepted'
}

export function setupInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; markInstalled(); notify() })
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
  }
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
export const isIOS = () => !/android/i.test(navigator.userAgent) && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

export const APP_LINKS = [
  { role: 'customer', path: '/app', icon: '🛒', name: 'Mee Bazar', te: 'కస్టమర్ యాప్', who: 'Customers' },
  { role: 'owner', path: '/partner', icon: '🏪', name: 'MB Partner', te: 'షాప్ ఓనర్ యాప్', who: 'Shop owners' },
  { role: 'delivery', path: '/delivery', icon: '🛵', name: 'MB Rider', te: 'డెలివరీ పార్ట్నర్ యాప్', who: 'Riders' },
  { role: 'sales', path: '/bdm', icon: '🧑‍💼', name: 'MB BDM', te: 'BDM యాప్', who: 'BDMs' },
  { role: 'admin', path: '/admin', icon: '🛡️', name: 'MB Admin', te: 'అడ్మిన్ యాప్', who: 'Only people you trust' },
]
// Opened from the website's "Install … app" button (link ends in ?install=1):
// show the install card at the top and already open, even if it was closed
// before. The flag is removed from the address so it doesn't stick around.
export const installRequested = (() => {
  try {
    const u = new URL(window.location.href)
    if (u.searchParams.get('install') !== '1') return false
    u.searchParams.delete('install')
    window.history.replaceState(null, '', u.pathname + u.search + u.hash)
    return true
  } catch { return false }
})()

const ROLE_APP = { customer: 'Mee Bazar app', owner: 'Shop Partner app', delivery: 'Rider app', admin: 'Admin app', area_partner: 'Area Partner app', sales: 'BDM app' }

export function useInstallState() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => listeners.delete(f) }, [])
  return { canPrompt: !!deferred, installed }
}

// Banner shown on the login screen and at the top of each app until it is installed.
export function InstallBanner({ role = 'customer', compact = false }) {
  const { canPrompt } = useInstallState()
  const key = 'mb_install_hide_' + role
  const [hidden, setHidden] = useState(() => !installRequested && hiddenUntil(key) > Date.now())
  const [help, setHelp] = useState(installRequested)
  if (isStandalone() || isNativeApp() || hidden || installed) return null

  async function install() {
    if (deferred) { await installNow(); setHelp(false); return }
    setHelp(true)
  }
  function close() {
    try { localStorage.setItem(key, String(Date.now() + 3 * 864e5)) } catch { /* storage blocked */ } // ask again after 3 days
    setHidden(true)
  }

  return (
    <div className={'install-banner' + (compact ? ' compact' : '') + (installRequested ? ' wanted' : '')}>
      <img src={ROLE_LOGO[role] || '/icons/icon-192.png'} alt="" width="40" height="40" />
      <div className="install-text">
        <b>Install {ROLE_APP[role]}</b>
        <small>ఫోన్ హోమ్ స్క్రీన్‌లో యాప్ లా పెట్టుకోండి · Opens fast, like an app</small>
      </div>
      <button className="btn primary sm" onClick={install}>{canPrompt ? '📲 Install' : '📲 How?'}</button>
      <button className="install-x" onClick={close} aria-label="Close">✕</button>
      {help && !canPrompt && (
        <div className="install-help">
          {isIOS() ? (
            <ol>
              <li>Open this page in <b>Safari</b></li>
              <li>Tap the <b>Share</b> button <span className="ios-share">⬆︎</span> at the bottom</li>
              <li>Tap <b>Add to Home Screen</b> → <b>Add</b></li>
            </ol>
          ) : (
            <ol>
              <li>Open this page in <b>Chrome</b></li>
              <li>Tap the <b>⋮</b> menu (top right)</li>
              <li>Tap <b>Add to Home screen</b> or <b>Install app</b> → <b>Install</b></li>
            </ol>
          )}
          <small className="muted">The {ROLE_APP[role]} icon will appear on your phone. Open it and login once.</small>
        </div>
      )}
    </div>
  )
}

// Admin: the app links to share on WhatsApp / print on posters.
export function AppLinksCard() {
  const base = 'https://www.meebazar.shop'
  const [copied, setCopied] = useState('')
  async function share(a) {
    const url = base + a.path
    const text = `${a.name} – ${a.te}\nOpen this link and tap "Install":\n${url}`
    if (navigator.share) { navigator.share({ title: a.name, text, url }).catch(() => {}); return }
    await navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(a.role); setTimeout(() => setCopied(''), 2000)
  }
  return (
    <div className="card">
      <b>📲 App links (Add to Home Screen)</b><br />
      <small className="muted">Send these links. On the phone they open the right login and show an Install button, so each person gets their own app icon.</small>
      {APP_LINKS.map((a) => (
        <div key={a.role} className="row" style={{ marginTop: 10 }}>
          <div>
            <b>{a.icon} {a.name}</b> <small className="muted">· {a.who}</small><br />
            <a href={a.path} target="_blank" rel="noreferrer">{base.replace('https://', '')}{a.path === '/' ? '' : a.path}</a>
          </div>
          <span>
            <a className="btn sm ghost" href={'https://wa.me/?text=' + encodeURIComponent(`${a.name} – ${a.te}\nOpen and tap "Install": ${base}${a.path}`)} target="_blank" rel="noreferrer">WhatsApp</a>
            <button className="btn sm ghost" onClick={() => share(a)}>{copied === a.role ? 'Copied ✓' : 'Share'}</button>
          </span>
        </div>
      ))}
    </div>
  )
}
