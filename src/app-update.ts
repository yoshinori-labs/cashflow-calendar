import { useEffect, useRef, useState } from 'react'

declare const __APP_VERSION__: string
export const appVersion = __APP_VERSION__
const app = 'cashflow-calendar'
type Release = {app: typeof app; id: string; version: string}
type Candidate = {worker: ServiceWorker; release: Release}

function parseRelease(value: unknown): Release {
  const release = value as Partial<Release> | null
  if (release?.app !== app || !/^[a-f0-9]{20}$/.test(release.id ?? '') ||
      !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(release.version ?? '')) {
    throw new Error('Invalid app release')
  }
  return release as Release
}

function workerRelease(worker: ServiceWorker): Promise<Release> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timeout = window.setTimeout(() => {
      channel.port1.close()
      reject(new Error('Service worker did not respond'))
    }, 3000)
    channel.port1.onmessage = event => {
      clearTimeout(timeout)
      channel.port1.close()
      try { resolve(parseRelease(event.data)) } catch (error) { reject(error) }
    }
    worker.postMessage({app, type: 'version'}, [channel.port2])
  })
}

function waitForInstall(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    function finish(error?: Error) {
      clearTimeout(timer)
      worker.removeEventListener('statechange', inspect)
      if (error) reject(error)
      else resolve()
    }
    function inspect() {
      if (['installed', 'activating', 'activated'].includes(worker.state)) finish()
      if (worker.state === 'redundant') finish(new Error('Download failed'))
    }
    const timer = window.setTimeout(() => finish(new Error('Download timed out')), 30000)
    worker.addEventListener('statechange', inspect)
    inspect()
  })
}

function waitForController(release: Release): Promise<void> {
  return new Promise((resolve, reject) => {
    const serviceWorker = navigator.serviceWorker
    function finish(error?: Error) {
      clearTimeout(timer)
      serviceWorker.removeEventListener('controllerchange', inspect)
      if (error) reject(error)
      else resolve()
    }
    function inspect() {
      const worker = serviceWorker.controller
      if (worker) void workerRelease(worker).then(current => {
        if (current.id === release.id && worker === serviceWorker.controller) finish()
      }).catch(() => {})
    }
    const timer = window.setTimeout(() => finish(new Error('Activation timed out')), 15000)
    serviceWorker.addEventListener('controllerchange', inspect)
    inspect()
  })
}

export function useAppUpdate(canApply: () => boolean) {
  const supported = import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext
  const checkRef = useRef<(manual?: boolean) => Promise<void>>(async () => {})
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const applying = useRef(false)
  const [busy, setBusy] = useState(false)
  const [candidate, setCandidate] = useState<Candidate>()
  const [deferred, setDeferred] = useState<string>()
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supported) return
    const sw = navigator.serviceWorker
    const base = new URL('./', window.location.href)
    const running = document.querySelector<HTMLMetaElement>('meta[name=app-release]')?.content
    let stopped = false
    let inFlight = false
    let report = false
    let lastCheck = -Infinity

    async function inspect(reg: ServiceWorkerRegistration, expected?: string) {
      const worker = reg.waiting ?? (reg.active?.state === 'activated' ? reg.active : null)
      if (!worker) return undefined
      const release = await workerRelease(worker)
      if (stopped || (worker !== reg.waiting && worker !== reg.active)) return undefined
      if (expected && release.id !== expected) throw new Error('Published release is not ready')
      const found = release.id === running ? undefined : {worker, release}
      setCandidate(found)
      return found
    }

    async function check(manual = false) {
      if (applying.current || stopped) return
      if (manual) {
        report = true
        setDeferred(undefined)
      }
      if (!navigator.onLine) {
        if (manual) setMessage('检查更新失败，请联网后重试。')
        report = false
        return
      }
      if (inFlight || (!manual && Date.now() - lastCheck < 5000)) return
      inFlight = true
      lastCheck = Date.now()
      setMessage('正在检查更新……')
      const controller = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), 10000)
      try {
        const response = await fetch(new URL('version.json', base), {
          cache: 'no-store', signal: controller.signal,
        })
        if (!response.ok) throw new Error('Release metadata unavailable')
        const latest = parseRelease(await response.json())
        if (stopped) return
        if (latest.id !== running) setMessage('正在下载新版本……')
        const existing = registration.current ?? await sw.getRegistration(base.href)
        const reg = existing?.scope === base.href ? existing :
          await sw.register(new URL('sw.js', base), { updateViaCache: 'none' })
        registration.current = reg
        if (latest.id !== running || !reg.active) await reg.update()
        if (reg.installing) await waitForInstall(reg.installing)
        const found = await inspect(reg, latest.id)
        if (stopped) return
        if (!found && latest.id !== running) throw new Error('Update not ready')
        setMessage(found || !report ? '' : '当前已是最新版本。')
      } catch {
        if (!stopped) setMessage('检查更新失败，请联网后重试。')
      } finally {
        clearTimeout(timeout)
        inFlight = false
        report = false
      }
    }

    function foreground() {
      if (document.visibilityState === 'visible') void check()
    }
    function online() {
      lastCheck = -Infinity
      foreground()
    }
    function controllerChanged() {
      const worker = sw.controller
      if (!worker || applying.current) return
      void workerRelease(worker).then(release => {
        if (!stopped && worker === sw.controller && release.id !== running) {
          setCandidate({worker, release})
          setMessage('')
        }
      }).catch(() => {})
    }
    checkRef.current = check
    window.addEventListener('focus', foreground)
    window.addEventListener('pageshow', foreground)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', foreground)
    sw.addEventListener('controllerchange', controllerChanged)
    void check()
    return () => {
      stopped = true
      window.removeEventListener('focus', foreground)
      window.removeEventListener('pageshow', foreground)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', foreground)
      sw.removeEventListener('controllerchange', controllerChanged)
    }
  }, [supported])

  async function apply() {
    if (!candidate || applying.current) return
    const blocked = '请先保存或取消当前编辑，并等待写入完成，再更新。'
    if (!canApply()) {
      setMessage(blocked)
      return
    }
    applying.current = true
    setBusy(true)
    setMessage('')
    let reloading = false
    try {
      if (candidate.worker.state === 'installed') {
        candidate.worker.postMessage({app, type: 'activate', id: candidate.release.id})
      }
      await waitForController(candidate.release)
      if (!canApply()) {
        setMessage(blocked)
        return
      }
      window.location.reload()
      reloading = true
    } catch {
      setMessage('更新未完成，请重试。')
    } finally {
      if (!reloading) {
        applying.current = false
        setBusy(false)
      }
    }
  }

  return {
    supported, message, busy, apply,
    available: candidate?.release,
    deferred: deferred === candidate?.release.id,
    defer: () => { setDeferred(candidate?.release.id); setMessage('已暂缓更新，可随时继续。') },
    check: () => checkRef.current(true),
  }
}
