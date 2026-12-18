// SMS OTP for "Forgot password", using Firebase Phone Auth.
// Firebase is loaded from Google's CDN only when someone actually taps
// "Forgot password?", so it does not slow down the normal app.
// Setup: docs/OTP_SETUP.md (needs VITE_FIREBASE_API_KEY etc. in Vercel).

import { logProblem } from './guard'

const FIREBASE_VERSION = '10.12.2'
// Firebase's public web settings (every visitor's browser gets them; they are not secrets).
// Kept here as the fallback because the Play Store app is built on GitHub, which does not
// have Vercel's settings: without them that app had no OTP at all.
const cfg = import.meta.env.VITE_FIREBASE_API_KEY ? {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
} : {
  apiKey: 'AIzaSyDbhmRHFQKDeavuk45xX9D1oT-mx0UfONI',
  authDomain: 'mee-bazar-55610.firebaseapp.com',
  projectId: 'mee-bazar-55610',
  appId: '1:649560009064:web:0fa4d5ada178a1e3f38edd',
}
export const otpEnabled = Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId)

let fbPromise
function firebase() {
  if (!fbPromise) {
    fbPromise = (async () => {
      const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`
      const appMod = await import(/* @vite-ignore */ `${base}/firebase-app.js`)
      const authMod = await import(/* @vite-ignore */ `${base}/firebase-auth.js`)
      const app = appMod.initializeApp(cfg, 'mee-bazar-otp')
      const auth = authMod.getAuth(app)
      auth.useDeviceLanguage()
      return { auth, A: authMod }
    })().catch((e) => { fbPromise = null; throw e })
  }
  return fbPromise
}

// Called when the "Forgot password" screen opens, so "Send OTP" does not wait for the download.
export function prepareOtp() { if (otpEnabled) firebase().catch(() => {}) }

// With a weak signal Firebase can wait for ever: give up and say so.
const withLimit = (promise, ms) => {
  let t
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no({ code: 'app/network-slow' }), ms) })]).finally(() => clearTimeout(t))
}

let verifier = null

// Sends the SMS. `containerId` is an empty <div> on the page (for the invisible
// "I'm not a robot" check). Returns an object to pass to verifyOtp().
export async function sendOtp(phone10, containerId) {
  try {
    const { auth, A } = await withLimit(firebase(), 25000)
    try { verifier?.clear() } catch { /* already gone */ }
    // Google allows one check per element, so every send needs a new one. Reusing the same
    // element made every "Resend OTP" (and every retry after an error) fail.
    const box = document.createElement('div')
    document.getElementById(containerId).replaceChildren(box)
    verifier = new A.RecaptchaVerifier(auth, box, { size: 'invisible' })
    // Long limit: Google may show a picture puzzle first.
    return await withLimit(A.signInWithPhoneNumber(auth, '+91' + phone10, verifier), 90000)
  } catch (e) {
    throw new Error(otpError(e))
  }
}

// Checks the 6-digit code. Returns a short-lived proof token for the server.
export async function verifyOtp(confirmation, code) {
  try {
    const { auth, A } = await firebase()
    const cred = await withLimit(confirmation.confirm(code), 30000)
    const token = await cred.user.getIdToken()
    await A.signOut(auth) // we only needed the proof, not a Firebase login
    return token
  } catch (e) {
    throw new Error(otpError(e))
  }
}

function otpError(e) {
  const c = e?.code || ''
  // Only the reason, never the number. A mistyped code is not a problem of the app.
  if (!c.includes('invalid-verification-code')) logProblem('error', `OTP: ${c || e?.message || e}`)
  if (c.includes('invalid-verification-code')) return 'Wrong OTP. Please check the SMS and try again.'
  if (c.includes('code-expired')) return 'OTP expired. Tap "Resend OTP".'
  if (c.includes('billing') || c.includes('quota')) return 'OTP SMS is not active right now. Please contact Mee Bazar support.'
  if (c.includes('too-many-requests')) return 'Too many attempts. Please try again after some time.'
  if (c.includes('invalid-phone-number')) return 'Please enter a valid 10-digit mobile number'
  if (c.includes('captcha') || c.includes('app-not-authorized') || c.includes('unauthorized-domain')) return 'OTP is not available on this app/website yet. Please contact support on WhatsApp.'
  if (c.includes('network')) return 'Network problem, please try again'
  console.error(e)
  return 'Could not send/verify OTP. Please try again.'
}
