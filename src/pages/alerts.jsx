import { useEffect, useState } from 'react'
import { enableRiderPush } from '../store'
import { unlockAudio, audioUnlocked, onAudioUnlock, testRing } from '../fx'

// Shared order-alert prompts for the rider app and the shop owner app.

const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent)
const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
// Asks the rider / shop owner / customer to allow notifications, so alerts reach
// them when Mee Bazar is minimized or the phone is locked.
// who = 'partner' (rider / shop: new orders) | 'customer' (my order updates)
export function PushAsk({ push, setPush, who = 'partner' }) {
  const [busy, setBusy] = useState(false)
  const cust = who === 'customer'
  const what = cust ? 'order updates (accepted, on the way, delivered)' : 'new orders'
  if (isIos && !installed) {
    return <div className="warn">📲 <b>Get {what} when the app is closed:</b> in Safari tap <b>Share ⬆️ → Add to Home Screen</b>, then open Mee Bazar from the home screen icon and allow notifications.</div>
  }
  if (push === 'unsupported') {
    return <div className="warn">📲 This app/browser can't show alerts when the phone is locked. Open <b>www.meebazar.shop</b> in <b>Google Chrome</b>, log in, and tap "Turn on alerts" there.</div>
  }
  if (push === 'denied') {
    return <div className="warn">🔕 <b>Notifications are blocked.</b> Tap the 🔒 lock next to the website address → <b>Permissions / Site settings</b> → <b>Notifications → Allow</b>, then reload. Without this, {cust ? 'you only see updates while Mee Bazar is open' : 'orders only ring while Mee Bazar is open'}.</div>
  }
  return (
    <button className="warn sound-ask" disabled={busy} onClick={async () => { setBusy(true); setPush(await enableRiderPush()); setBusy(false) }}>
      📲 <b>{push === 'error' ? 'Could not turn on alerts — tap to try again.' : cust ? 'Turn on order updates' : 'Turn on order alerts'}</b> {busy ? 'Please wait…' : `Get ${what} even when Mee Bazar is minimized or the phone is locked. Tap and choose Allow.`}
    </button>
  )
}

// Keeps this phone registered for alerts on every app open (subscriptions can
// expire or change), without asking again. Returns the current state.
export function usePushAutoRenew(enabled = true) {
  const [push, setPush] = useState(() => (!('Notification' in window) || !('PushManager' in window) ? 'unsupported' : Notification.permission))
  useEffect(() => {
    if (enabled && push === 'granted') enableRiderPush().then(setPush)
  }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  return [push, setPush]
}

// Phones block sound until the page is tapped once: show a tap-to-enable
// card until then, and a Test button after.
export function SoundAsk() {
  const [on, setOn] = useState(audioUnlocked())
  useEffect(() => onAudioUnlock(() => setOn(true)), [])
  if (!on) {
    return (
      <button className="warn sound-ask" onClick={() => unlockAudio()}>
        🔕 <b>Order sound is off.</b> Tap here once to turn on the order ring.
      </button>
    )
  }
  return (
    <div className="row sound-ok">
      <small className="muted">🔔 Order ring is on · keep phone volume up</small>
      <button className="btn ghost sm" onClick={() => testRing()}>Test sound</button>
    </div>
  )
}
