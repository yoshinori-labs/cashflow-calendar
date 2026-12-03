// Network-first for the app shell. Keep the last successful navigation for offline use.
const cacheName = 'cashflow-calendar-shell-v1'
const scope = self.registration.scope

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const response = await fetch(scope, { cache: 'reload' })
    if (!response.ok) throw new Error('App shell unavailable')
    const html = await response.clone().text()
    const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)]
      .map(match => new URL(match[1], scope).href)
    await cache.addAll(assets)
    await cache.put(scope, response)
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || !url.href.startsWith(scope)) return
  const navigation = event.request.mode === 'navigate'
  const asset = url.href.startsWith(new URL('assets/', scope).href)
  if (!navigation && !asset) return

  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const key = navigation ? scope : event.request
    if (asset) {
      const cached = await cache.match(key)
      if (cached) return cached
    }
    try {
      const response = await fetch(event.request)
      if (response.ok) await cache.put(key, response.clone())
      return response
    } catch (error) {
      const cached = await cache.match(key)
      if (cached) return cached
      throw error
    }
  })())
})
