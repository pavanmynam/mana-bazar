// Opening any app link (customer, shop, rider, BDM, area, admin) on a phone that does not
// have that app yet brings up this box at once. Where the browser allows it, one tap on
// Install adds the app. iPhones and browsers inside other apps do not allow that, so there
// it shows the exact taps instead.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { installNow, installRequested, isIOS, isStandalone, useInstallState } from './install'
import { isNativeApp } from './platform'
import { ROLE_LOGO } from './christmas'
import { roleFromPath, ROLE_PATHS } from './pages/Auth'

const NAME = { customer: 'Mee Bazar', owner: 'Mee Bazar Partner', delivery: 'Mee Bazar Rider', admin: 'Mee Bazar Admin', area_partner: 'Mee Bazar Area Partner', sales: 'Mee Bazar BDM' }
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
const ANDROID = /android/i.test(ua)
const IN_APP = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\//i.test(ua) // a page shown inside another app
const read = (k) => { try { return Number(localStorage.getItem(k) || 0) } catch { return 0 } }
const write = (k, v) => { try { localStorage.setItem(k, String(v)) } catch { /* private mode */ } }

const ShareGlyph = () => <svg className="ip-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.500M8 7l4-4 4 4M7 10.500H5.500v10h13v-10H17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
const PlusGlyph = () => <svg className="ip-glyph" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M12 8.500v7M8.5 12h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>

export function InstallPopup() {
  const role = roleFromPath()
  const { canPrompt, installed } = useInstallState()
  const hideKey = `mb_pop_hide_${role}`
  const [open, setOpen] = useState(() => !isStandalone() && !isNativeApp() && (ANDROID || isIOS()) &&
    (installRequested || (read(hideKey) < Date.now() && !read(`mb_installed_${role}`))))
  const [waited, setWaited] = useState(false) // Chrome needs a few seconds to say it can install
  useEffect(() => { const t = setTimeout(() => setWaited(true), 5000); return () => clearTimeout(t) }, [])
  const [busy, setBusy] = useState(false)
  if (!open) return null
  const close = () => { write(hideKey, Date.now() + 864e5); setOpen(false) } // ask again tomorrow

  const link = `${window.location.host}${ROLE_PATHS[role]}?install=1`
  const chrome = `intent://${link}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent('https://' + link)};end`
  async function install() {
    setBusy(true)
    const ok = await installNow(role)
    setBusy(false)
    if (!ok) close()
  }

  let body
  if (installed) {
    body = <><p className="ip-ok">✓ Installed</p><p>ఫోన్ హోమ్ స్క్రీన్‌లో <b>{NAME[role]}</b> ఐకాన్ నొక్కి తెరవండి.<br /><small className="muted">It can take a few seconds. Open the app from your home screen.</small></p><button className="btn primary block" onClick={() => setOpen(false)}>OK</button></>
  } else if (canPrompt) {
    body = <><p>ఈ యాప్‌ని మీ ఫోన్‌లో పెట్టుకోండి. Play Store అవసరం లేదు.<br /><small className="muted">Install this app on your phone. It takes 5 seconds.</small></p><button className="btn primary block ip-go" disabled={busy} onClick={install}>{busy ? 'Please wait…' : 'Install'}</button></>
  } else if (isIOS()) {
    body = (
      <>
        <p>iPhone లో ఇలా 3 సార్లు నొక్కండి:</p>
        <ol className="ip-steps">
          <li><ShareGlyph /><span><b>Share</b> నొక్కండి<small>At the bottom or top of the screen. On newer iPhones: first <b>•••</b>, then Share.</small></span></li>
          <li><PlusGlyph /><span><b>Add to Home Screen</b> నొక్కండి<small>Scroll the list up if you do not see it.</small></span></li>
          <li><span className="ip-glyph ip-add">Add</span><span>పైన <b>Add</b> నొక్కండి<small>The app icon comes to your home screen.</small></span></li>
        </ol>
        {IN_APP && <small className="muted">Share కనిపించకపోతే ఈ లింక్‌ని Safari లో తెరవండి: {link}</small>}
      </>
    )
  } else if (!waited && !IN_APP) {
    body = <p className="ip-wait"><span className="ip-spin" />సిద్ధం చేస్తున్నాం… Getting ready…</p>
  } else if (IN_APP || !/Chrome\//.test(ua) || /SamsungBrowser|VivoBrowser|HeyTapBrowser|MiuiBrowser|OPR\//.test(ua)) {
    body = <><p>ఇన్‌స్టాల్ చేయడానికి ఈ పేజీని <b>Chrome</b> లో తెరవండి. అక్కడ <b>Install</b> బటన్ వస్తుంది.<br /><small className="muted">Open in Chrome, then tap Install.</small></p><a className="btn primary block ip-go" href={chrome}>Open in Chrome</a></>
  } else {
    body = (
      <>
        <p>Chrome లో ఇలా నొక్కండి:</p>
        <ol className="ip-steps">
          <li><span className="ip-glyph ip-dots">⋮</span><span>పైన కుడివైపు <b>⋮</b> నొక్కండి<small>The three dots at the top right.</small></span></li>
          <li><PlusGlyph /><span><b>Add to Home screen</b> లేదా <b>Install app</b> నొక్కండి</span></li>
          <li><span className="ip-glyph ip-add">Install</span><span><b>Install</b> నొక్కండి</span></li>
        </ol>
        <small className="muted">ఇప్పటికే ఇన్‌స్టాల్ అయి ఉంటే, హోమ్ స్క్రీన్‌లో ఐకాన్ నుంచి తెరవండి.</small>
        <a className="btn ghost block" style={{ marginTop: 10 }} href={chrome}>Button not working? Open in Chrome</a>
      </>
    )
  }
  return createPortal(
    <div className="sheet-backdrop ip-back">
      <div className="sheet ip-sheet" role="dialog" aria-modal="true" aria-label={`Install ${NAME[role]}`}>
        <img src={ROLE_LOGO[role] || '/icons/icon-192.png'} alt="" width="76" height="76" />
        <h3>{NAME[role]}</h3>
        {body}
        {!installed && <button className="link ip-later" onClick={close}>Not now · తర్వాత</button>}
      </div>
    </div>, document.body)
}
