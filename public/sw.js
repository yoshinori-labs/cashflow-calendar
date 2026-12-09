// Cache only a complete app shell whose HTML and assets belong to this release.
const release = /* CASHFLOW_RELEASE */ null
const { version } = release
const scope = self.registration.scope
const prefix = 'cashflow-calendar:program:' + scope + ':'
const cacheName = prefix + release.id
const scopePath = new URL(scope).pathname
const assetBase = new URL('assets/', scope).href
const legacyCaches = [
  'cashflow-calendar-shell-v1', 'cashflow-calendar-shell-0.0.2',
  'cashflow-calendar-shell-0.0.2.1', 'cashflow-calendar-shell-0.0.3',
]

function isAssetResponse(url, response) {
  if (!response?.ok || response.redirected) return false
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  return url.endsWith('.css') ? mime === 'text/css' :
    /^(application|text)\/(x-)?(java|ecma)script$/.test(mime)
}

async function shellAssets(response) {
  if (!response?.ok || response.redirected || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') || '')) {
    throw new Error('App shell unavailable')
  }
  const html = await response.clone().text()
  if (!html.includes(`name="app-version" content="${version}"`) ||
      !html.includes(`name="app-release" content="${release.id}"`)) throw new Error('App shell version mismatch')
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css))"/g)]
    .map(match => new URL(match[1], scope).href))]
  if (!assets.some(url => url.endsWith('.js')) || !assets.some(url => url.endsWith('.css')) ||
      !assets.every(url => url.startsWith(assetBase))) throw new Error('App shell assets unavailable')
  return assets
}

async function refreshShell(cache) {
  const url = new URL(release.shell, scope)
  const html = await fetch(url, { cache: 'no-store' })
  const assets = await shellAssets(html)
  const responses = await Promise.all(assets.map(async asset => {
    const response = await fetch(asset, { cache: 'reload' })
    if (!isAssetResponse(asset, response)) throw new Error('Invalid app asset response')
    return response
  }))
  await Promise.all(assets.map((asset, index) => cache.put(asset, responses[index])))
  await cache.put(scope, html.clone())
  return html
}

async function cachedShell(cache) {
  try {
    const html = await cache.match(scope)
    const assets = await shellAssets(html)
    const valid = await Promise.all(assets.map(async asset => isAssetResponse(asset, await cache.match(asset))))
    return valid.every(Boolean) ? html : undefined
  } catch {
    return undefined
  }
}

function recoveryPage() {
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>现金流日历暂时无法启动</title>
    <main style="font: 1rem/1.6 system-ui; max-width: 32rem; margin: 3rem auto; padding: 1rem">
      <h1>现金流日历暂时无法启动</h1>
      <p>应用文件暂时不可用。请联网后重试，你的本地财务记录仍保存在浏览器中。</p>
      <a href="./index.html?cashflow-retry=1">重新加载应用</a>
      <a href="./update.html">打开更新协助页</a>
    </main></html>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      await refreshShell(await caches.open(cacheName))
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
  })())
})

self.addEventListener('message', event => {
  const message = event.data
  if (message?.app !== release.app) return
  if (message.type === 'version') event.ports[0]?.postMessage(release)
  if (message.type === 'activate' && message.id === release.id) {
    event.waitUntil((async () => {
      if (await cachedShell(await caches.open(cacheName))) await self.skipWaiting()
    })())
  }
})

self.addEventListener('activate', event => {
  // Older tabs have no release handshake. Keep their assets until they close.
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || !url.href.startsWith(scope)) return

  if (event.request.mode === 'navigate' && [scopePath, scopePath + 'index.html'].includes(url.pathname)) {
    event.respondWith((async () => {
      try {
        const cache = await caches.open(cacheName)
        const cached = await cachedShell(cache)
        if (cached && !url.searchParams.has('cashflow-retry')) return cached
        try {
          return await refreshShell(cache)
        } catch {
          return cached ?? recoveryPage()
        }
      } catch {
        try { return await fetch(event.request) } catch { return recoveryPage() }
      }
    })())
  } else if (url.href.startsWith(assetBase)) {
    event.respondWith((async () => {
      try {
        const cached = await (await caches.open(cacheName)).match(event.request)
        if (isAssetResponse(url.href, cached)) return cached
        // Other tabs may still run an older, valid shell after this worker takes control.
        for (const name of await caches.keys()) {
          if (name === cacheName || (!name.startsWith(prefix) && !legacyCaches.includes(name))) continue
          const previous = await (await caches.open(name)).match(event.request)
          if (isAssetResponse(url.href, previous)) return previous
        }
      } catch {
        // Cache restrictions must not block loading directly from Pages.
      }
      return fetch(event.request)
    })())
  }
})
