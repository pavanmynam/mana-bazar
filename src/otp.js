// SMS OTP for "Forgot password", using Firebase Phone Auth.
// Firebase is loaded from Google's CDN only when someone actually taps
// "Forgot password?", so it does not slow down the normal app.
// Setup: docs/OTP_SETUP.md (needs VITE_FIREBASE_API_KEY etc. in Vercel).

const FIREBASE_VERSION = '10.12.2'
const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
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

let verifier = null

// Sends the SMS. `containerId` is an empty <div> on the page (for the invisible
// "I'm not a robot" check). Returns an object to pass to verifyOtp().
export async function sendOtp(phone10, containerId) {
  const { auth, A } = await firebase()
  try { verifier?.clear() } catch { /* already gone */ }
  verifier = new A.RecaptchaVerifier(auth, containerId, { size: 'invisible' })
  try {
    return await A.signInWithPhoneNumber(auth, '+91' + phone10, verifier)
  } catch (e) {
    throw new Error(otpError(e))
  }
}

// Checks the 6-digit code. Returns a short-lived proof token for the server.
export async function verifyOtp(confirmation, code) {
  const { auth, A } = await firebase()
  try {
    const cred = await confirmation.confirm(code)
    const token = await cred.user.getIdToken()
    await A.signOut(auth) // we only needed the proof, not a Firebase login
    return token
  } catch (e) {
    throw new Error(otpError(e))
  }
}

function otpError(e) {
  const c = e?.code || ''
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
