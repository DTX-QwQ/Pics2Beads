// The build supplies version and [relative path, integrity] pairs.
const scope = self.registration.scope
const prefix = 'pics2-beads:' + scope + ':'
const cacheName = prefix + version
const urls = new Map(assets.map(([path, integrity]) => [new URL(path, scope).href, integrity]))
const entry = new URL('index.html', scope).href

self.addEventListener('install', event => {
  // One atomic batch. A missing file or a response from another release fails installation.
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    try {
      await cache.addAll(Array.from(urls, ([url, integrity]) =>
        new Request(url, { cache: 'reload', integrity })))
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
  })())
})

// Let the browser wait for the previous version's last window to close.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate') url.search = ''
  const key = url.href === scope ? entry : url.href
  if (!urls.has(key)) return
  event.respondWith((async () => {
    const cached = await caches.match(key, { cacheName })
    return cached ?? fetch(key, { integrity: urls.get(key) })
  })())
})
