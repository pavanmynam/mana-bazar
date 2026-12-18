// Mee Bazar service worker: lets phones install the site as an app.
// Pages and data always come from the network (so nothing goes stale);
// built files in /assets/ never change, so they are cached for speed.
// v2: v1 could keep the web page itself under a design file's name (asked for while a new
// version was going live), and that phone then showed the app without any design.
const CACHE = 'mb-assets-v2'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/assets/')) return
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const page = (r) => (r.headers.get('content-type') || '').includes('text/html') // never a real asset
    const hit = await c.match(e.request)
    if (hit && !page(hit)) return hit
    // no-cache: the phone's own cache may hold the same wrong answer for a year
    const res = await fetch(e.request, { cache: 'no-cache' })
    if (page(res)) return new Response('', { status: 404 })
    if (res.ok) c.put(e.request, res.clone())
    return res
  }))
})

// Rider order alerts (Web Push): shows a notification even when Mee Bazar is
// minimized or the phone is locked. Tapping it opens the rider app.
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { body: e.data && e.data.text() } }
  e.waitUntil(self.registration.showNotification(d.title || '🛵 New delivery order', {
    body: d.body || 'Open Mee Bazar to accept',
    tag: d.tag || 'mb-order', renotify: true, requireInteraction: true,
    vibrate: [500, 200, 500, 200, 500, 200, 500],
    icon: /^\/partner/.test(d.url || '') ? '/icons/partner-192.png' : /^\/(bdm|sales)/.test(d.url || '') ? '/icons/bdm-192.png' : /^\/delivery/.test(d.url || '/delivery') ? '/icons/rider-192.png' : '/icons/icon-192.png', badge: '/icons/icon-192.png',
    data: { url: d.url || '/delivery' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL((e.notification.data && e.notification.data.url) || '/delivery', self.location.origin).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(url))
    if (open) return open.focus()
    return self.clients.openWindow(url)
  }))
})
