// The Google Play app is declared with "no health features" (a Personal Play
// account may not publish prescription-medicine apps). So in the Android app:
// no ℞ medicines for customers, no prescription upload, and shops view
// prescriptions on the website instead. The website keeps everything.
//
// VITE_PLAY_BUILD=1 is set by .github/workflows/android.yml; the Capacitor
// check is a fallback in case a build forgets the flag.
export function isNativeApp() {
  const C = typeof window !== 'undefined' ? window.Capacitor : null
  if (!C) return false
  return C.isNativePlatform ? C.isNativePlatform() : (C.getPlatform && C.getPlatform() !== 'web')
}

export const OTC_ONLY = import.meta.env.VITE_PLAY_BUILD === '1' || isNativeApp()

// Can a customer see and order this product in this app?
export const sellable = (p) => !(OTC_ONLY && p?.rxRequired)
