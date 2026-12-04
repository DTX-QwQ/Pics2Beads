// The fixture evaluator feeds decoded RGBA on stdin. Use the same Web binding
// and palette order as the Worker, including its one-based matrix indices.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'

const [bindings, sourceWidth, sourceHeight] = process.argv.slice(2)
const { default: init, BeadImage } = await import(pathToFileURL(join(bindings, 'bead_wasm.js')))
await init({ module_or_path: await readFile(join(bindings, 'bead_wasm_bg.wasm')) })
const { colors } = JSON.parse(await readFile(new URL('../src/data/mard-221.json', import.meta.url), 'utf8'))
const palette = Uint8Array.from(colors.flatMap(({ hex }) => [...Buffer.from(hex.slice(1), 'hex')]))
const sw = Number(sourceWidth)
const sh = Number(sourceHeight)
const image = new BeadImage(sw, sh, await buffer(process.stdin))
const crop = Float64Array.of(0, 0, sw, sh)
const cases = []
try {
  for (const [longEdge, maxColors] of [[52, 32], [52, 8], [104, 32]]) {
    const size = n => Math.max(1, Math.round(n * longEdge / Math.max(sw, sh)))
    const width = size(sw)
    const height = size(sh)
    const settings = { mode: 'clusterOutline', mergeRadius: 0.06, protectLines: true,
      edgeEnhancement: false, dither: false, cleanup: false, maxColors }
    const times = []
    let matrix, clusters
    for (let run = 0; run <= 3; run++) {
      const start = performance.now()
      const result = image.convertPattern(width, height, palette, settings, crop)
      const elapsed = performance.now() - start
      try {
        const current = result.takeMatrix()
        if (run === 0) {
          matrix = current
          clusters = result.sourceClusterCount
        } else {
          times.push(elapsed)
          assert.deepEqual(current, matrix)
          assert.equal(result.sourceClusterCount, clusters)
        }
      } finally {
        result.free()
      }
    }
    assert.equal(matrix.length, width * height)
    assert.ok(matrix.every(index => index <= colors.length))
    const actualColors = new Set(matrix.filter(Boolean)).size
    assert.ok(actualColors <= maxColors)
    cases.push({ longEdge, maxColors, width, height, settings, clusters, actualColors,
      milliseconds: times.sort((a, b) => a - b)[1], matrix: Array.from(matrix) })
  }
} finally {
  image.free()
}
process.stdout.write(JSON.stringify(cases))
