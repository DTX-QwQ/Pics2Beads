import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

// Exercise the actual generated script after pnpm build, without browser dependencies.
const dist = new URL('../dist/', import.meta.url)
const read = path => readFileSync(new URL(path, dist))
const scope = 'https://example.test/'

function serviceWorker(caches) {
  const handlers = {}
  const self = {
    registration: { scope },
    clients: { claim() {} },
    addEventListener(type, handler) { handlers[type] = handler },
  }
  runInNewContext(read('sw.js').toString(), { self, caches, URL, Request })
  return (type, request) => {
    let result
    const capture = promise => { result = promise }
    handlers[type]({ request, waitUntil: capture, respondWith: capture })
    return result
  }
}

test('生产缓存覆盖转换、导出、字体和图标，逐文件核对完整性', async () => {
  const requests = new Map()
  const dispatch = serviceWorker({
    open: () => ({ addAll(batch) {
      for (const request of batch) requests.set(request.url.slice(scope.length), request)
    } }),
  })
  await dispatch('install')
  const manifest = JSON.parse(read('manifest.webmanifest'))
  const paths = ['index.html', 'manifest.webmanifest', 'fonts/workbench-sc.woff2', 'fonts/chart-sc.ttf',
    ...manifest.icons.map(icon => icon.src), ...readdirSync(new URL('assets/', dist)).map(name => 'assets/' + name)]
  const worker = paths.find(path => path.startsWith('assets/convert.worker-'))
  const wasmDir = readdirSync(dist).find(name => name.startsWith('wasm-'))
  assert.ok(worker && wasmDir && read(worker).includes(wasmDir))
  assert.ok(paths.some(path => path.startsWith('assets/patternPdf-')))
  assert.ok(paths.some(path => path.endsWith('.js') && read(path).includes('mard-221-alfonse-doudou')))
  paths.push(wasmDir + '/bead_wasm.js', wasmDir + '/bead_wasm_bg.wasm')
  for (const path of paths) assert.ok(requests.has(path), path)
  for (const [path, request] of requests) {
    assert.equal(request.integrity, 'sha256-' + createHash('sha256').update(read(path)).digest('base64'), path)
  }
})

test('安装失败仅删除未完成的版本，离线导航限定在应用入口', async () => {
  const deleted = []
  let installing
  const dispatch = serviceWorker({
    open(name) {
      installing = name
      return { async addAll() { throw new Error('下载中断') } }
    },
    delete(name) { deleted.push(name) },
    match(key, { cacheName }) { return { key, cacheName } },
  })
  await assert.rejects(dispatch('install'), /下载中断/)
  assert.deepEqual(deleted, [installing])
  const navigate = path => dispatch('fetch', { url: scope + path, method: 'GET', mode: 'navigate' })
  assert.deepEqual(await navigate('?launch=1'), { key: scope + 'index.html', cacheName: installing })
  assert.equal(navigate('作品.json'), undefined)
  assert.equal(dispatch('fetch', new Request(scope, { method: 'POST' })), undefined)
  assert.equal(dispatch('fetch', new Request('https://other.test/index.html')), undefined)
})
