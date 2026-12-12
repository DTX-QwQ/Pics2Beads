import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runnerImport } from 'vite'
import { countMaterials, createPattern, parsePaletteJson } from '../src/models/pattern.ts'

const { module: { exportFile, prepareChart } } = await runnerImport('./src/render/patternExport.ts')
const { module: { detailRegions, renderPdf } } = await runnerImport('./src/render/patternPdf.ts')
const font = readFileSync(new URL('../public/fonts/chart-sc.ttf', import.meta.url))
const card = parsePaletteJson(readFileSync(new URL('./fixtures/红蓝测试色卡.json', import.meta.url), 'utf8'))

function sheet(width, height, matrix, palette = card, pitchMm = 2.6) {
  const pattern = createPattern({ width, height, matrix, palette })
  return { pattern, usage: countMaterials(pattern), pitchMm, majorGridLines: false }
}

test('PNG 和 PDF 的尺寸与用量取自已确认图纸，擦掉一格后 CSV 同步', async () => {
  const matrix = Array.from({ length: 2028 }, (_, i) => i % 52 < 26 ? 1 : 2)
  const original = sheet(52, 39, matrix)
  const chart = prepareChart(original)
  assert.equal(chart.usage, original.usage)
  assert.match(chart.dimensions, /52 × 39 格.*2\.6 mm\/格.*13\.52 × 10\.14 cm/)
  assert.match(chart.totals, /实际 2 色.*共 2,028 颗/)
  matrix[0] = 0
  const edited = sheet(52, 39, matrix)
  const csv = await exportFile('csv', edited, '红蓝.对半.png')
  assert.equal(csv.name, '红蓝.对半-52x39-备料清单.csv')
  assert.equal(await csv.blob.text(), '色卡名称,色号,颗数\r\n"红蓝测试色卡","R",1013\r\n"红蓝测试色卡","B",1014\r\n')
  assert.equal(edited.usage.totalBeads, 2027)
  assert.equal(chart.pattern.matrix[0], 1)
  assert.match(prepareChart({ ...edited, pitchMm: 5 }).dimensions, /26 × 19\.5 cm/)
})

test('UTF-8 CSV 按快照顺序保留前导零、大小写、逗号、双引号和换行', async () => {
  const palette = {
    ...card, name: '卡,"A"\r\n测试',
    colors: ['001', 'aB', 'Ab', 'x,"y"\nz', '未用'].map(code => ({ code, hex: '#FFFFFF' })),
  }
  const { blob } = await exportFile('csv', sheet(3, 2, [4, 3, 0, 1, 2, 1], palette))
  assert.equal(blob.type, 'text/csv;charset=utf-8')
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf])
  assert.equal(await blob.text(), [
    '色卡名称,色号,颗数',
    '"卡,""A""\r\n测试","001",2',
    '"卡,""A""\r\n测试","aB",1',
    '"卡,""A""\r\n测试","Ab",1',
    '"卡,""A""\r\n测试","x,""y""\nz",1', '',
  ].join('\r\n'))
})

test('全空图保留尺寸，清单没有虚构的材料行，局部留白单独标图案尺寸', async () => {
  const empty = sheet(29, 16, Array(464).fill(0))
  const chart = prepareChart(empty)
  assert.equal(chart.motif, '')
  assert.match(chart.dimensions, /29 × 16 格.*7\.54 × 4\.16 cm/)
  assert.match(chart.totals, /实际 0 色.*共 0 颗/)
  assert.equal(await (await exportFile('csv', empty)).blob.text(), '色卡名称,色号,颗数\r\n')
  assert.equal(prepareChart(sheet(2, 2, [0, 0, 2, 1])).motif, '图案约 0.52 × 0.26 cm')
})

test('PDF 真实编码嵌入字体，常用红蓝图与图例同页，大图另附四页分区', async () => {
  for (const [w, h, pages] of [[52, 39, 1], [29, 16, 1], [104, 78, 5]]) {
    const matrix = Array.from({ length: w * h }, (_, i) => i % w < w / 2 ? 1 : 2)
    const blob = renderPdf(prepareChart(sheet(w, h, matrix)), font)
    assert.equal(blob.type, 'application/pdf')
    const data = Buffer.from(await blob.arrayBuffer()).toString('latin1')
    assert.ok(data.startsWith('%PDF-'))
    assert.match(data, /\/FontFile2\b/)
    assert.match(data, /\/ToUnicode\b/)
    assert.equal(data.match(/\/Type \/Page\b/g).length, pages)
  }
})

test('横竖大图的 PDF 分区按行排列，每格恰好覆盖一次', () => {
  for (const [w, h] of [[104, 78], [104, 104], [121, 83], [63, 127], [1, 137]]) {
    const cells = new Uint8Array(w * h)
    let previous = -1
    for (const { x, y, width, height } of detailRegions(w, h, w > h)) {
      assert.ok(x >= 0 && y >= 0 && x + width <= w && y + height <= h)
      assert.ok(y * w + x > previous)
      previous = y * w + x
      for (let row = y; row < y + height; row++) {
        for (let col = x; col < x + width; col++) cells[row * w + col]++
      }
    }
    assert.ok(cells.every(count => count === 1))
  }
})
