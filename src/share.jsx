// "Share" for customers: sends the app link to a friend with the phone's own share box
// (WhatsApp, SMS…). Where the phone has none (the Play Store app), a small sheet offers
// WhatsApp and Copy. The link opens the app's login with the install card, not the website.
import { useState } from 'react'
import { createPortal } from 'react-dom'

const LINK = 'https://www.meebazar.shop/login?install=1'
const TEXT = 'Mee Bazar – మన ఊరి షాపులన్నీ ఒకే యాప్‌లో. Groceries, medicines, vegetables & more, delivered home 🛒'

export function ShareApp({ row }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: 'Mee Bazar', text: TEXT, url: LINK }); return } catch (e) { if (e?.name === 'AbortError') return }
    }
    setCopied(false); setOpen(true)
  }
  async function copy() {
    try { await navigator.clipboard.writeText(LINK); setCopied(true) } catch { window.prompt('Copy this link', LINK) }
  }
  const icon = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.3 10.700l7.4-4.200M8.3 13.300l7.4 4.2" stroke="currentColor" strokeWidth="2" /><circle cx="6" cy="12" r="3" fill="currentColor" /><circle cx="18" cy="5.3" r="3" fill="currentColor" /><circle cx="18" cy="18.7" r="3" fill="currentColor" /></svg>
  return (
    <>
      {row
        ? <button type="button" className="share-row" onClick={share}><span>{icon}</span><span><b>Share Mee Bazar</b><small>Send the app to friends and family</small></span></button>
        : <button type="button" className="share-btn" onClick={share} aria-label="Share Mee Bazar app">{icon}Share</button>}
      {open && createPortal(
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="sheet share-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share Mee Bazar">
            <button className="sheet-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            <h3>Share Mee Bazar</h3>
            <p className="muted">Your friend taps the link and the app opens.</p>
            <a className="btn block share-wa" href={`https://wa.me/?text=${encodeURIComponent(`${TEXT}\n${LINK}`)}`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>WhatsApp</a>
            <button className="btn ghost block" onClick={copy}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
          </div>
        </div>, document.body)}
    </>
  )
}
