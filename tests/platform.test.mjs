import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Exercise both JS plugins. Only replace the IPC transport, including binary write headers.
globalThis.isTauri = true
async function loadFiles(android = false) {
  const vite = await createServer({
    configFile: false,
    define: { 'import.meta.env.VITE_ANDROID': JSON.stringify(String(android)) },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  after(() => vite.close())
  return vite.ssrLoadModule('/src/platform/files.ts')
}
const files = await loadFiles()
const androidFiles = await loadFiles(true)

function mockDialogs(selection, bytes = new Uint8Array()) {
  const calls = []
  globalThis.window = { __TAURI_INTERNALS__: {
    invoke(command, args, options) {
      calls.push({ command, args, options })
      if (command.startsWith('plugin:dialog|')) return selection
      if (bytes instanceof Error) throw bytes
      if (command === 'plugin:fs|read_file') return bytes.buffer
      if (command !== 'plugin:fs|write_file') throw new Error(command)
    },
  } }
  return calls
}

test('取消打开或保存只关闭系统对话框，不读写文件', async () => {
  const calls = mockDialogs(null)
  assert.equal(await files.pickImage(), null)
  assert.equal(await files.pickPaletteFile(), null)
  assert.equal(await files.pickWorkFile(), null)
  assert.equal(await files.saveFile(new Blob(), '备料.csv'), false)
  assert.deepEqual(calls.map(c => c.command), [
    'plugin:dialog|open', 'plugin:dialog|open', 'plugin:dialog|open', 'plugin:dialog|save',
  ])
})

test('Android 选图保留系统提供的名称和格式，复制原图，区分取消与读取失败', async t => {
  const calls = mockDialogs(null)
  const bytes = Uint8Array.of(0, 128, 255)
  const photo = new File([bytes], '近色 01.png', { type: 'image/png' })
  let selected = photo
  globalThis.document = {
    body: { append() {} },
    createElement() {
      return {
        remove() {},
        click() {
          assert.equal(this.accept, 'image/*')
          this.files = [selected]
          if (selected) this.onchange()
          else this.oncancel()
        },
      }
    },
  }
  t.after(() => { delete globalThis.document })
  const file = await androidFiles.pickImage()
  assert.notEqual(file, photo)
  assert.equal(file.name, photo.name)
  assert.equal(file.type, photo.type)
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes)
  selected = null
  assert.equal(await androidFiles.pickImage(), null)
  selected = { arrayBuffer: async () => { throw new Error('private path') } }
  await assert.rejects(androidFiles.pickImage(), /无法读取所选图片/)
  assert.equal(calls.length, 0)
  assert.equal(await androidFiles.pickWorkFile(), null)
  assert.equal(await androidFiles.pickPaletteFile(), null)
  assert.deepEqual(calls.map(c => c.command), ['plugin:dialog|open', 'plugin:dialog|open'])
})

test('本机路径和文件 URI 原样交给文件系统，仅从末段取得显示名', async () => {
  const bytes = Uint8Array.of(0, 128, 255)
  for (const [path, name] of [
    ['D:\\原图\\蓝色 50%.PNG', '蓝色 50%.PNG'],
    ['/home/user/蓝色 #1.png', '蓝色 #1.png'],
    ['file:///private/tmp/%E8%93%9D%20%23.png', '蓝 #.png'],
    ['content://provider/document/primary%3APictures%2F%E8%93%9D.png?token=123', '蓝.png'],
    ['content://media/images/401', '导入图片'],
  ]) {
    const calls = mockDialogs(path, bytes)
    const file = await files.pickImage()
    assert.equal(calls[1].args.path, path)
    assert.equal(file.name, name)
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes)
  }
})

test('另存只建议文件名，所有格式都按原 URI 写入全部字节', async () => {
  const path = 'content://provider/document/primary%3ADocuments%2F42'
  const bytes = Uint8Array.of(0, 13, 10, 255)
  for (const name of ['作品.pics2beads.json', '图纸.png', '图纸.pdf', '清单.csv']) {
    const calls = mockDialogs(path)
    assert.equal(await files.saveFile(new Blob([bytes]), '../临时\\' + name), true)
    assert.equal(calls[0].args.options.defaultPath, name)
    assert.equal(calls[1].command, 'plugin:fs|write_file')
    assert.equal(decodeURIComponent(calls[1].options.headers.path), path)
    assert.deepEqual(calls[1].args, bytes)
  }
})

test('Android 仅在下载目录写入成功后刷新长度，禁止截断或创建新文件', async () => {
  const path = 'content://com.android.providers.downloads.documents/document/42'
  const bytes = Uint8Array.of(0, 19, 255)
  const calls = mockDialogs(path)
  assert.equal(await androidFiles.saveFile(new Blob([bytes]), '图纸.png'), true)
  assert.deepEqual(calls.map(c => c.command), ['plugin:dialog|save', 'plugin:fs|write_file', 'plugin:fs|write_file'])
  assert.deepEqual(calls[1].args, bytes)
  assert.equal(decodeURIComponent(calls[2].options.headers.path), path)
  assert.deepEqual(JSON.parse(calls[2].options.headers.options), { append: true, create: false })
  assert.equal(calls[2].args.length, 0)

  const failed = mockDialogs(path, new Error('access denied'))
  await assert.rejects(androidFiles.saveFile(new Blob(), '图纸.png'), /保存失败/)
  assert.equal(failed.length, 2)
  const other = mockDialogs('content://other.provider/document/42')
  await androidFiles.saveFile(new Blob([bytes]), '图纸.png')
  assert.equal(other.length, 2)
})

test('读写失败与取消分开处理，不暴露系统路径', async () => {
  mockDialogs('/private/file.json', new Error('access denied'))
  await assert.rejects(files.pickWorkFile(), /读取.*权限/)
  await assert.rejects(files.saveFile(new Blob(), '拼豆.png'), /保存失败.*权限/)
})
