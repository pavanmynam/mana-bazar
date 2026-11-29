// Voice search in Indian languages.
// - Android app: the phone's own Google speech engine (native plugin
//   @capacitor-community/speech-recognition, added in the Android build).
// - Website (Chrome / Edge / Safari): the browser's speech recognition.
// The customer picks the language once (Telugu by default); we remember it.

export const VOICE_LANGS = [
  { code: 'te-IN', label: 'తెలుగు' },
  { code: 'hi-IN', label: 'हिंदी' },
  { code: 'en-IN', label: 'English' },
  { code: 'ur-IN', label: 'اردو' },
  { code: 'ta-IN', label: 'தமிழ்' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ' },
  { code: 'mr-IN', label: 'मराठी' },
]
const KEY = 'mb_voice_lang'
export function savedVoiceLang() {
  try { return localStorage.getItem(KEY) || 'te-IN' } catch { return 'te-IN' }
}
export function saveVoiceLang(code) {
  try { localStorage.setItem(KEY, code) } catch { /* ignore */ }
}

// Talks to the native plugin through the Capacitor bridge that the Android
// app injects into the page (the website itself does not bundle Capacitor).
function nativePlugin() {
  const C = typeof window !== 'undefined' ? window.Capacitor : null
  if (!C) return null
  const native = C.isNativePlatform ? C.isNativePlatform() : (C.getPlatform && C.getPlatform() !== 'web')
  if (!native) return null
  const has = C.isPluginAvailable ? C.isPluginAvailable('SpeechRecognition')
    : (C.PluginHeaders || []).some((h) => h.name === 'SpeechRecognition')
  if (!has) return null
  if (C.registerPlugin) { try { return C.registerPlugin('SpeechRecognition') } catch { /* fall through */ } }
  if (!C.nativePromise) return null
  const call = (m) => (o) => C.nativePromise('SpeechRecognition', m, o || {})
  return { available: call('available'), requestPermissions: call('requestPermissions'), start: call('start') }
}
const WebSR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null

export function voiceSupported() {
  return Boolean(nativePlugin() || WebSR)
}

// Listens once. onPartial(text) shows words while the person is speaking.
// Resolves with the best guesses (most likely first); [] if nothing was heard.
export async function listen(lang, onPartial) {
  const native = nativePlugin()
  if (native) {
    const { available } = await native.available().catch(() => ({ available: false }))
    if (!available) throw new Error('Voice search is not available on this phone. Please install/update the "Google" app.')
    const perm = await native.requestPermissions().catch(() => null)
    if (perm && perm.speechRecognition && perm.speechRecognition !== 'granted') throw new Error('Please allow microphone permission for Mee Bazar in phone Settings.')
    const res = await native.start({ language: lang, maxResults: 5, partialResults: false, popup: false })
    return (res?.matches || []).filter(Boolean)
  }
  if (!WebSR) throw new Error('Voice search works in Chrome. Please type instead.')
  return new Promise((resolve, reject) => {
    const r = new WebSR()
    r.lang = lang
    r.interimResults = true
    r.maxAlternatives = 5
    r.continuous = false
    let finals = []
    r.onresult = (e) => {
      const res = e.results[e.results.length - 1]
      if (res.isFinal) finals = Array.from(res).map((a) => a.transcript.trim()).filter(Boolean)
      else onPartial?.(res[0].transcript)
    }
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') resolve([])
      else if (e.error === 'not-allowed' || e.error === 'service-not-allowed') reject(new Error('Please allow the microphone for this site.'))
      else if (e.error === 'network') reject(new Error('Voice needs internet. Please check your connection.'))
      else reject(new Error('Could not hear clearly. Please try again.'))
    }
    r.onend = () => resolve(finals)
    try { r.start() } catch (err) { reject(err) }
    listen.stop = () => { try { r.stop() } catch { /* ignore */ } }
  })
}

// "2 kilo బియ్యం కావాలి please" -> "బియ్యం": drop quantities and filler
// words people say out loud but that are not part of a product name.
const FILLERS = [
  // English
  'i', 'want', 'need', 'please', 'give', 'me', 'show', 'search', 'for', 'some', 'buy', 'order', 'get', 'a', 'an', 'the', 'kg', 'kilo', 'kilos', 'gram', 'grams', 'litre', 'liter', 'litres', 'packet', 'packets', 'one', 'two', 'half',
  // Telugu
  'కావాలి', 'కావాలండి', 'ఇవ్వండి', 'ఇవ్వు', 'చూపించు', 'చూపించండి', 'కిలో', 'కిలోలు', 'లీటర్', 'లీటరు', 'ప్యాకెట్', 'అర', 'ఒక', 'రెండు', 'కొంచెం', 'దయచేసి', 'నాకు', 'కి',
  // Hindi
  'चाहिए', 'दो', 'दीजिए', 'दिखाओ', 'मुझे', 'किलो', 'लीटर', 'पैकेट', 'आधा', 'एक', 'कृपया', 'का', 'की', 'के',
]
const FILLER_SET = new Set(FILLERS)
export function cleanSpoken(text) {
  const words = String(text || '').toLowerCase().replace(/[.,!?।]/g, ' ').split(/\s+/).filter(Boolean)
  const kept = words.filter((w) => !FILLER_SET.has(w) && !/^\d+([.,]\d+)?$/.test(w))
  return (kept.length ? kept : words).join(' ')
}
