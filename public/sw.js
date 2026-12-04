// Install one complete app shell before taking over the previous version.
const version = '0.0.2'
const cacheName = `cashflow-calendar-shell-${version}`
const scope = self.registration.scope

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(scope, { cache: 'reload' })
    if (!response.ok) throw new Error('App shell unavailable')
    const html = await response.clone().text()
    if (!html.includes(`name="app-version" content="${version}"`)) {
      throw new Error('App shell version mismatch')
    }
    const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)]
      .map(match => new URL(match[1], scope).href)
    const cache = await caches.open(cacheName)
    await cache.addAll(assets)
    await cache.put(scope, response)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name =>
      name.startsWith('cashflow-calendar-shell-') && name !== cacheName,
    ).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || !url.href.startsWith(scope)) return
  const navigation = event.request.mode === 'navigate' && url.pathname === new URL(scope).pathname
  const asset = url.href.startsWith(new URL('assets/', scope).href)
  if (!navigation && !asset) return

  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return await cache.match(navigation ? scope : event.request) ?? fetch(event.request)
  })())
})
