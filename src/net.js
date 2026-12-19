// Weak signal in shops: the request never reaches the server, or its reply is lost.
// NET_MSG: anything (an order may have gone through, so look first).
// SAVE_MSG: items and photos, which are safe to send again.
export const NET_MSG = 'నెట్ సరిగా లేదు. అయ్యిందో లేదో చూసి, మళ్ళీ ప్రయత్నించండి. (Weak internet. Check if it was done, then try again.)'
export const SAVE_MSG = 'నెట్ సరిగా లేదు. Refresh చేయకండి, మళ్ళీ Save నొక్కండి. (Weak internet. Do not refresh, tap Save again.)'

export function isNetError(error) {
  if (!error || error.code) return false // the database answered
  const m = `${error.name || ''} ${error.message || error}`
  return /Failed to fetch|Load failed|NetworkError|network ?error|network request failed|fetch failed|AbortError|TimeoutError|aborted|timed out/i.test(m)
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Runs a Supabase call; on a network error it is tried again by itself.
// Only for calls that are safe to repeat (same row id, same file name).
export async function withRetry(run, waits = [1000, 3000]) {
  for (let i = 0; ; i++) {
    let r
    try { r = await run(i) } catch (error) { r = { data: null, error } }
    if (!isNetError(r.error) || i >= waits.length) return r
    await wait(waits[i])
  }
}

// Gives up one try after `ms`, so "Saving…" can never stay for ever.
export async function limited(query, ms = 25000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try { return await query.abortSignal(ctl.signal) } finally { clearTimeout(t) }
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
