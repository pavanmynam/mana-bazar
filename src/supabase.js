import { createClient } from '@supabase/supabase-js'

// Public project URL + anon key. These are safe to ship in the browser:
// Row Level Security rules in the database decide what each user can do.
// Override with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in Vercel if
// the project ever changes. NEVER put the service_role key here.
const url = import.meta.env.VITE_SUPABASE_URL || 'https://lnuptsingyembirjzjzr.supabase.co'
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxudXB0c2luZ3llbWJpcmp6anpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3Njg2NDYsImV4cCI6MjExMTM0NDY0Nn0.skZIPHW5wJ8DSOX2BojIpqAI1UOKwpY4t-4zHFrQw5I'

// One phone can be a customer, a rider and a shop owner at the same time
// (3 apps on the home screen). Each app keeps its OWN login on the phone, so
// logging in to one never logs the others out. The app is picked from the link:
// / customer · /partner shop owner · /delivery rider · /bdm · /area · /admin.
const SLOT_OF = { partner: 'owner', shop: 'owner', delivery: 'delivery', rider: 'delivery', admin: 'admin', area: 'area', 'area-partner': 'area', bdm: 'sales', sales: 'sales', salesman: 'sales' }
function slotFromPath() {
  let p = '/'
  try { p = decodeURIComponent(window.location.pathname) } catch { p = window.location.pathname }
  const first = p.toLowerCase().replace(/[^a-z/-]+$/, '').split('/')[1] || ''
  const slot = SLOT_OF[first]
  if (slot) return slot
  // A BDM / Area Partner who tapped "🛒 Shop" keeps their own login in the shopping app.
  try {
    if (localStorage.getItem('mb_view_as') === 'customer') {
      for (const s of ['sales', 'area']) if (localStorage.getItem(`sb-mb-${s}-auth-token`)) return s
    }
  } catch { /* private mode */ }
  return 'customer'
}
export const LOGIN_SLOT = typeof window === 'undefined' ? 'customer' : slotFromPath()
const STORAGE_KEY = `sb-mb-${LOGIN_SLOT}-auth-token`

// Before this change every app shared one login. Move that old login into the
// app it belongs to (by its login type), so nobody is logged out by the update.
const OLD_KEY = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
try {
  const old = localStorage.getItem(OLD_KEY)
  if (old && !localStorage.getItem(STORAGE_KEY)) {
    const email = JSON.parse(old)?.user?.email || ''
    const type = (email.match(/\.([a-z_]+)@users\.manabazar\.app$/) || [])[1] // customer | owner | delivery | admin
    const slotOfType = { customer: 'customer', owner: 'owner', delivery: 'delivery', admin: 'admin' }[type]
    // BDM and Area Partner log in with their customer login.
    const fits = slotOfType === LOGIN_SLOT || (type === 'customer' && (LOGIN_SLOT === 'sales' || LOGIN_SLOT === 'area'))
    if (fits) {
      localStorage.setItem(STORAGE_KEY, old)
      localStorage.removeItem(OLD_KEY) // one login, one owner (refresh tokens must not be shared)
    }
  }
} catch { /* private mode / bad data: just log in again */ }

// A read that gets no answer in 25 seconds is given up, so a weak signal can never leave the
// app waiting for ever. Only reads: an order or payment that is slow must not be cut off.
export function fetchWithLimit(input, init = {}, limit = 25000) {
  const method = (init.method || input?.method || 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return fetch(input, init)
  const ctl = new AbortController()
  const stop = () => ctl.abort()
  if (init.signal) { if (init.signal.aborted) stop(); else init.signal.addEventListener('abort', stop, { once: true }) }
  const t = setTimeout(stop, limit)
  return fetch(input, { ...init, signal: ctl.signal }).finally(() => { clearTimeout(t); init.signal?.removeEventListener('abort', stop) })
}

export const supabase = createClient(url, anonKey, {
  global: { fetch: (input, init) => fetchWithLimit(input, init) },
  // Stay logged in on this phone until the user taps Logout (like Zepto):
  // the login is saved on the device and refreshed automatically.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: STORAGE_KEY },
})
