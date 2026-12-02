import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'

// The application imports the generated files locally. Run this script only to refresh them.
const repository = 'HansBug/pindou-color-data'
const commit = '178dafbc9e77d3de556550dbd058270200129186'
const paletteId = 'mard-221-alfonse-doudou'
const dataPath = `${paletteId}/colors.json`
const rawBase = `https://raw.githubusercontent.com/${repository}/${commit}/`
const sourceBase = `https://github.com/${repository}/blob/${commit}/`
const output = new URL('../src/data/', import.meta.url)

async function fetchFile(path) {
  const response = await fetch(rawBase + path)
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

const [data, license] = await Promise.all([fetchFile(dataPath), fetchFile('LICENSE')])
const upstream = JSON.parse(data.toString('utf8'))
assert.equal(upstream.id, paletteId)
assert.equal(upstream.colors.length, 221)
assert.match(upstream.generated_at, /^\d{4}-\d{2}-\d{2}$/)
assert.match(license.toString('utf8'), /^MIT License/)

const colors = upstream.colors.map(({ code, hex }) => {
  assert.equal(typeof code, 'string')
  assert.ok(code.trim().length > 0)
  assert.match(hex, /^#[0-9A-Fa-f]{6}$/)
  return { code, hex }
})
assert.equal(new Set(colors.map(({ code }) => code)).size, colors.length)

const palette = {
  id: paletteId,
  name: 'MARD 221',
  version: upstream.generated_at,
  source: {
    label: '屏幕参考色',
    description: upstream.description,
    repository,
    commit,
    url: sourceBase + dataPath,
    license: 'MIT',
    licenseUrl: sourceBase + 'LICENSE',
  },
  colors,
}

await mkdir(output, { recursive: true })
await writeFile(new URL('mard-221.json', output), JSON.stringify(palette, null, 2) + '\n')
await writeFile(new URL('MARD-LICENSE.txt', output), license)
console.log(`${palette.name} · ${palette.version} · ${colors.length} 色 · ${commit}`)
