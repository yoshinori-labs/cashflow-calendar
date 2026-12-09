import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const scope = 'https://example.test/cashflow-calendar/'
const release = { app: 'cashflow-calendar', version: '0.0.3.1', id: '0123456789abcdef0123', shell: 'shell-fixture.html' }
const cacheName = `cashflow-calendar:program:${scope}:${release.id}`
const js = scope + 'assets/main-a.js'
const css = scope + 'assets/main-a.css'
const html = () => new Response(
  `<meta name="app-version" content="${release.version}"><meta name="app-release" content="${release.id}"><script src="./assets/main-a.js"></script><link href="./assets/main-a.css">`,
  { headers: { 'content-type': 'text/html; charset=utf-8' } },
)
const javascript = () => new Response('console.log("ok")', { headers: { 'content-type': 'text/javascript' } })
const stylesheet = () => new Response('body {}', { headers: { 'content-type': 'text/css' } })
const worker = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
  .replace('/* CASHFLOW_RELEASE */ null', JSON.stringify(release))

function fixture() {
  const buckets = new Map()
  const handlers = new Map()
  const network = new Map([[scope + release.shell, html], [js, javascript], [css, stylesheet]])
  let activated = false
  const caches = {
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map())
      const records = buckets.get(name)
      return {
        async match(key) { return records.get(key.url ?? key)?.clone() },
        async put(key, response) { records.set(key, response.clone()) },
      }
    },
    async delete(name) { return buckets.delete(name) },
    async keys() { return [...buckets.keys()] },
  }
  runInNewContext(worker, {
    URL, Response, caches,
    fetch: async request => {
      const url = new URL(request.url ?? request)
      const response = network.get(url.origin + url.pathname)
      if (!response) throw new Error('Network unavailable')
      return response()
    },
    self: {
      registration: { scope },
      clients: { claim: async () => undefined },
      skipWaiting: async () => { activated = true },
      addEventListener: (type, handler) => handlers.set(type, handler),
    },
  })
  return {
    buckets, network, caches,
    get activated() { return activated },
    event(type, request, payload = {}) {
      let result
      const receive = promise => { result = promise }
      handlers.get(type)({ request, waitUntil: receive, respondWith: receive, ...payload })
      return result
    },
  }
}

test('rejects HTML served as JavaScript before activating a release', async () => {
  const site = fixture()
  site.network.set(js, html)
  await assert.rejects(site.event('install'), /Invalid app asset response/)
  assert.equal(site.activated, false)
  assert.equal(await (await site.caches.open(cacheName)).match(scope), undefined)
})

test('reports the release and activates only on explicit confirmation of the matching verified shell', async () => {
  const site = fixture()
  await site.event('install')
  assert.equal(site.activated, false)
  let reported
  site.event('message', null, {
    data: {app: release.app, type: 'version'},
    ports: [{postMessage: value => { reported = value }}],
  })
  assert.equal(reported.id, release.id)
  site.event('message', null, { data: {app: 'workout-log', type: 'activate', id: release.id} })
  assert.equal(site.activated, false)
  const cache = await site.caches.open(cacheName)
  await cache.put(js, html())
  const activate = () => site.event('message', null, { data: {app: release.app, type: 'activate', id: release.id} })
  await activate()
  assert.equal(site.activated, false)
  await cache.put(js, javascript())
  await activate()
  assert.equal(site.activated, true)
})

test('repairs poisoned shell online and serves the verified files offline', async () => {
  const site = fixture()
  await site.event('install')
  const cache = await site.caches.open(cacheName)
  await cache.put(js, html())
  const navigation = { url: scope, method: 'GET', mode: 'navigate' }
  assert.equal((await site.event('fetch', navigation)).status, 200)
  assert.equal((await cache.match(js)).headers.get('content-type'), 'text/javascript')
  site.network.clear()
  assert.equal((await site.event('fetch', navigation)).status, 200)
  assert.equal((await site.event('fetch', { ...navigation, url: js, mode: 'cors' })).status, 200)
  await cache.put(scope, new Response('<script src="./assets/obsolete.js"></script>', { headers: { 'content-type': 'text/html' } }))
  const recovery = await site.event('fetch', navigation)
  assert.equal(recovery.status, 503)
  assert.match(await recovery.text(), /重新加载应用/)
})

test('retains previous client caches and ignores sibling project requests', async () => {
  const site = fixture()
  await site.event('install')
  for (const name of ['cashflow-calendar-shell-v1', 'cashflow-calendar-shell-0.0.2', 'cashflow-calendar-shell-0.0.2.1', 'workout-log-shell']) {
    await site.caches.open(name)
  }
  await site.event('activate')
  assert.deepEqual([...site.buckets.keys()].sort(), [
    'cashflow-calendar-shell-0.0.2', 'cashflow-calendar-shell-0.0.2.1', 'cashflow-calendar-shell-v1',
    cacheName, 'workout-log-shell',
  ])
  assert.equal(site.event('fetch', { url: 'https://example.test/workout-log/', method: 'GET', mode: 'navigate' }), undefined)
})

test('serves previous hashed assets to tabs that stay on the old document', async () => {
  const site = fixture()
  await site.event('install')
  const old = await site.caches.open('cashflow-calendar-shell-0.0.3')
  const previous = scope + 'assets/main-old.js'
  await old.put(previous, javascript())
  site.network.clear()
  await site.event('activate')
  const response = await site.event('fetch', { url: previous, method: 'GET', mode: 'cors' })
  assert.equal(response.headers.get('content-type'), 'text/javascript')
})
