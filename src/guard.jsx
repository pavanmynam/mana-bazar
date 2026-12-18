// Keeps the app standing: a crash shows a "starting again" screen instead of a blank page
// and reloads by itself; crashes, freezes and failed loads are written to app_errors (no
// names, numbers or addresses) so the daily check can see them.
import { Component } from 'react'
import { supabase, LOGIN_SLOT } from './supabase'

/* global __BUILD_ID__ */
const VERSION = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__.slice(0, 8) : 'dev'
const seen = new Set()
export function logProblem(kind, message) {
  const msg = String(message || '').slice(0, 600)
  if (!import.meta.env.PROD || !msg || seen.size >= 6 || seen.has(kind + msg)) return
  seen.add(kind + msg)
  try {
    supabase.rpc('log_app_error', { p_kind: kind, p_message: msg, p_page: window.location.pathname, p_role: LOGIN_SLOT, p_version: VERSION, p_device: navigator.userAgent }).then(() => {}, () => {})
  } catch { /* reporting must never cause a problem of its own */ }
}
const text = (e) => (e?.stack ? String(e.stack).split('\n').slice(0, 4).join(' | ') : String(e?.message || e || ''))
// Weak signal, or noise from the browser and its extensions: nothing to fix in the app.
const NOISE = /ResizeObserver|Script error|Failed to fetch|Load failed|NetworkError|AbortError|aborted|timed out|extension:\/\//i

export function setupGuard() {
  window.addEventListener('error', (e) => { const m = text(e.error || e.message); if (e.message && !NOISE.test(m)) logProblem('error', m) })
  window.addEventListener('unhandledrejection', (e) => { const m = text(e.reason); if (!NOISE.test(m)) logProblem('error', m) })
  // Freeze: the one-second tick comes 6 or more seconds late while the app is on the screen.
  let last = Date.now(), shownAt = Date.now()
  document.addEventListener('visibilitychange', () => { last = shownAt = Date.now() })
  setInterval(() => {
    const now = Date.now(), late = now - last - 1000
    last = now
    if (!document.hidden && late > 6000 && late < 60000 && now - shownAt > 15000) logProblem('freeze', `Screen stuck for about ${Math.round(late / 1000)} s`)
  }, 1000)
}

const KEY = 'mb_crash_at'
export class Guard extends Component {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  componentDidCatch(e, info) {
    logProblem('crash', `${text(e)} @ ${(info?.componentStack || '').split('\n').slice(1, 4).join(' ').trim()}`)
    let lately = true
    try { lately = Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60000; sessionStorage.setItem(KEY, String(Date.now())) } catch { /* private mode: no reload loop */ }
    if (!lately) setTimeout(() => window.location.reload(), 1500)
  }
  render() {
    if (!this.state.bad) return this.props.children
    return (
      <div className="auth">
        <div className="auth-hero"><img className="logo-img-big" src="/logo.svg" alt="" /><h1>Mee Bazar</h1><p>ఒక్క క్షణం… మళ్ళీ తెరుస్తున్నాం</p></div>
        <div className="card auth-card center">
          <h2>Starting again…</h2>
          <p>మీ లాగిన్, కార్ట్ అలాగే ఉంటాయి. తెరుచుకోకపోతే కింద నొక్కండి.</p>
          <button className="btn primary block" onClick={() => window.location.reload()}>Open again</button>
        </div>
      </div>
    )
  }
}
// Decoration only: if a drawing fails, leave it out and keep the shop working.
export class Quiet extends Component {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  componentDidCatch(e) { logProblem('error', `decoration: ${text(e)}`) }
  render() { return this.state.bad ? null : this.props.children }
}
