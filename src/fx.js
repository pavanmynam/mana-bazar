// Small UI effects: tap sounds and animations, each with an on/off switch
// (Profile → Sounds / Animations). Sounds are made with the Web Audio API,
// so there are no audio files to download.
const KEY = 'manabazar_fx_v1'
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
let prefs = { sound: true, motion: true, ...read() }

export const fxPrefs = () => ({ ...prefs })
export function setFxPref(k, v) {
  prefs = { ...prefs, [k]: v }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* private mode */ }
  applyMotion()
}
function applyMotion() {
  document.documentElement.classList.toggle('no-anim', !prefs.motion)
}

let ctx = null
function tone(freq, dur = 0.06, vol = 0.05, type = 'sine', delay = 0, slideTo = null) {
  if (!prefs.sound) return
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    const t = ctx.currentTime + delay
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g); g.connect(ctx.destination)
    o.start(t); o.stop(t + dur + 0.02)
  } catch { /* no audio available */ }
}

export const sfx = {
  tap: () => tone(1400, 0.035, 0.025, 'triangle'),
  add: () => { tone(520, 0.08, 0.06, 'sine', 0, 880) },
  remove: () => { tone(700, 0.07, 0.045, 'sine', 0, 420) },
  success: () => { tone(660, 0.12, 0.06); tone(880, 0.12, 0.06, 'sine', 0.1); tone(1320, 0.2, 0.05, 'sine', 0.2) },
  error: () => { tone(220, 0.15, 0.06, 'square') },
}

// Rider "new order" alarm (Rapido style): a loud ring + vibration that
// repeats until stopRing(). It uses an <audio> element (a WAV made here in
// code), because on iPhone the Web Audio API is muted by the silent switch
// while <audio> still plays. It plays even when tap sounds are switched off.
// Phones only allow sound after the user has touched the page once, so the
// first tap anywhere "unlocks" it (see unlockAudio / audioUnlocked).
let ringEl = null
let unlocked = false
const unlockWatchers = new Set()
function ringWav() {
  const rate = 22050, beep = 0.16, gap = 0.06, pattern = [988, 1319, 988, 1319], pause = 0.5
  const total = Math.ceil(rate * (pattern.length * (beep + gap) + pause))
  const data = new Int16Array(total)
  let i = 0
  for (const f of pattern) {
    const n = Math.floor(rate * beep)
    for (let k = 0; k < n; k++) {
      const env = Math.min(1, k / 200, (n - k) / 200)
      data[i + k] = Math.round(Math.sign(Math.sin((2 * Math.PI * f * k) / rate)) * 0.6 * env * 32767)
    }
    i += n + Math.floor(rate * gap)
  }
  const buf = new ArrayBuffer(44 + data.length * 2), v = new DataView(buf)
  const str = (o, t) => { for (let k = 0; k < t.length; k++) v.setUint8(o + k, t.charCodeAt(k)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, data.length * 2, true)
  new Int16Array(buf, 44).set(data)
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}
function ringAudio() {
  if (!ringEl) { ringEl = new Audio(ringWav()); ringEl.loop = true; ringEl.preload = 'auto' }
  return ringEl
}
let ringing = false, vibTimer = null
export function startRing() {
  if (ringing) return
  ringing = true
  const a = ringAudio()
  a.muted = false; a.volume = 1; a.currentTime = 0
  a.play().catch(() => { /* not unlocked yet: the banner asks for a tap */ })
  const vib = () => { try { navigator.vibrate?.([500, 200, 500, 200, 500]) } catch { /* not supported */ } }
  vib(); vibTimer = setInterval(vib, 2200)
}
export function stopRing() {
  ringing = false
  clearInterval(vibTimer); vibTimer = null
  if (ringEl) { ringEl.pause(); ringEl.currentTime = 0 }
  try { navigator.vibrate?.(0) } catch { /* not supported */ }
}
// Call during a tap: plays the ring silently for a moment so the phone
// allows it to ring later without a tap.
export function unlockAudio() {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
  } catch { /* no audio available */ }
  if (unlocked) return
  const a = ringAudio()
  if (ringing) { a.play().then(() => setUnlocked()).catch(() => {}); return }
  a.muted = true
  a.play().then(() => { if (!ringing) { a.pause(); a.currentTime = 0 } a.muted = false; setUnlocked() })
    .catch(() => { a.muted = false })
}
function setUnlocked() { unlocked = true; unlockWatchers.forEach((f) => f()) }
export const audioUnlocked = () => unlocked
export function onAudioUnlock(f) { unlockWatchers.add(f); return () => unlockWatchers.delete(f) }
export function testRing() { unlockAudio(); startRing(); setTimeout(stopRing, 2500) }

// One listener for the whole app: picks a sound from what was tapped.
export function installFx() {
  applyMotion()
  const firstTap = () => unlockAudio()
  document.addEventListener('pointerdown', firstTap, { capture: true, passive: true })
  document.addEventListener('touchend', firstTap, { capture: true, passive: true })
  document.addEventListener('click', firstTap, { capture: true, passive: true })
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, .btn, a, label.radio, .chips button, .photo-pick, .mp-add')
    if (!el || el.disabled) return
    const txt = (el.textContent || '').trim()
    if (el.matches('.btn.add') || (el.closest('.qty') && txt === '+')) sfx.add()
    else if (el.closest('.qty') && txt === '−') sfx.remove()
    else sfx.tap()
  }, { capture: true, passive: true })
}
