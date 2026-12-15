import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Exercise both JS plugins. Only replace the IPC transport, including binary write headers.
globalThis.isTauri = true
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const files = await vite.ssrLoadModule('/src/platform/files.ts')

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

test('读写失败与取消分开处理，不暴露系统路径', async () => {
  mockDialogs('/private/file.json', new Error('access denied'))
  await assert.rejects(files.pickWorkFile(), /读取.*权限/)
  await assert.rejects(files.saveFile(new Blob(), '拼豆.png'), /保存失败.*权限/)
})
