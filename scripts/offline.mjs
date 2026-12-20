import { createHash } from 'node:crypto'
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** @returns {import('vite').Plugin} */
export function offline() {
  let wasmDir
  return {
    name: 'pics2-offline',
    apply: 'build',
    config() {
      // wasm-bindgen resolves the binary relative to its JS module.
      const hash = createHash('sha256')
      for (const file of ['bead_wasm.js', 'bead_wasm_bg.wasm']) {
        hash.update(readFileSync(new URL('../public/wasm/' + file, import.meta.url)))
      }
      wasmDir = 'wasm-' + hash.digest('hex').slice(0, 20)
      return { define: { 'import.meta.env.WASM_DIR': JSON.stringify(wasmDir) } }
    },
    writeBundle({ dir }) {
      // Windows can deny a directory rename while a generated file is open.
      const source = join(dir, 'wasm')
      cpSync(source, join(dir, wasmDir), { recursive: true })
      rmSync(source, { recursive: true, maxRetries: 5, retryDelay: 100 })
      const files = readdirSync(dir, { recursive: true })
        .map(path => path.replaceAll('\\', '/'))
        .filter(path => /\.(html|js|css|wasm|woff2|ttf|svg|png|webmanifest|txt)$/.test(path) && path !== 'sw.js')
        .sort()
      const assets = files.map(path => [
        path, 'sha256-' + createHash('sha256').update(readFileSync(join(dir, path))).digest('base64'),
      ])
      const worker = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
      const version = createHash('sha256').update(worker).update(JSON.stringify(assets)).digest('hex')
      writeFileSync(join(dir, 'sw.js'),
        `const version = '${version}'\nconst assets = ${JSON.stringify(assets, null, 2)}\n${worker}`)
    },
  }
}
