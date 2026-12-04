import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cellsToCm, cmToCells, fullSizeCm, occupiedGridSize, scaledGrid } from '../src/models/dimensions.ts'
import { countMaterials, createPattern, defaultSettings, getCell, parsePaletteJson, validatePalette } from '../src/models/pattern.ts'

function fixture(name) {
  return readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')
}

const redBlue = parsePaletteJson(fixture('红蓝测试色卡'))

test('格距和厘米换算保留取整后的长宽及裁剪区方向', () => {
  assert.deepEqual(scaledGrid({ width: 400, height: 300 }, 'width', 52), { width: 52, height: 39 })
  assert.deepEqual(scaledGrid({ width: 300, height: 400 }, 'height', 52), { width: 39, height: 52 })
  assert.deepEqual(scaledGrid({ width: 300, height: 300 }, 'width', 52), { width: 52, height: 52 })
  assert.deepEqual(scaledGrid({ width: 5000, height: 1 }, 'width', 16), { width: 16, height: 1 })
  assert.equal(cmToCells(5, 2.6), 19)
  assert.equal(cellsToCm(19, 2.6), 4.94)
  assert.equal(cmToCells(0.01, 5), 1)
  assert.equal(cmToCells(0, 2.6), null)
  assert.equal(cmToCells(Infinity, 2.6), null)
  assert.equal(fullSizeCm(52, 39), '13.52 × 10.14 cm')
  assert.equal(fullSizeCm(52, 39, 5), '26 × 19.5 cm')
})

test('外围留白用含两端的非空格包围盒，中央空洞不缩短图案跨度', () => {
  const input = { width: 4, height: 4, palette: redBlue }
  const matrix = [0, 0, 0, 0, 0, 1, 2, 0, 0, 2, 1, 0, 0, 0, 0, 0]
  const box = occupiedGridSize(createPattern({ ...input, matrix }))
  assert.deepEqual(box, { width: 2, height: 2 })
  assert.equal(fullSizeCm(4, 4), '1.04 × 1.04 cm')
  assert.equal(fullSizeCm(box.width, box.height), '0.52 × 0.52 cm')
  matrix.fill(0)
  assert.equal(occupiedGridSize(createPattern({ ...input, matrix })), null)
  matrix[3] = 1
  assert.deepEqual(occupiedGridSize(createPattern({ ...input, matrix })), { width: 1, height: 1 })
  matrix[12] = 2
  assert.deepEqual(occupiedGridSize(createPattern({ ...input, matrix })), { width: 4, height: 4 })
})

test('2 × 2 红蓝图纸按快照计数，空格不耗豆', () => {
  const pattern = createPattern({
    width: 2, height: 2, palette: redBlue, matrix: new Uint16Array([1, 2, 0, 2]),
  })
  assert.deepEqual(countMaterials(pattern), {
    paletteName: '红蓝测试色卡',
    materials: [
      { index: 1, code: 'R', name: '红', hex: '#FF0000', count: 1 },
      { index: 2, code: 'B', name: '蓝', hex: '#0000FF', count: 2 },
    ],
    totalBeads: 3,
    actualColors: 2,
  })
})

test('左上角为原点，换行跨过 width 格', () => {
  const pattern = createPattern({ width: 3, height: 2, palette: redBlue, matrix: [0, 0, 1, 2, 1, 0] })
  assert.equal(getCell(pattern, 0, 0), 0)
  assert.equal(getCell(pattern, 2, 0), 1)
  assert.equal(getCell(pattern, 0, 1), 2)
  assert.equal(getCell(pattern, 1, 1), 1)
  for (const [x, y] of [[3, 0], [0, 2], [-1, 1], [0, 0.5]]) {
    assert.throws(() => getCell(pattern, x, y), RangeError)
  }
})

test('JSON 往返保留 001、大小写、缺省名称和原始顺序', () => {
  const text = fixture('前导零色卡')
  const palette = parsePaletteJson('\uFEFF' + text)
  const reopened = parsePaletteJson(JSON.stringify(palette))
  assert.deepEqual(reopened, JSON.parse(text))
  assert.deepEqual(reopened.colors.map(color => color.code), ['001', 'aB', 'Ab'])
  const pattern = createPattern({ width: 2, height: 1, palette: reopened, matrix: [3, 1] })
  assert.deepEqual(countMaterials(pattern).materials.map(item => item.code), ['001', 'Ab'])
})

test('图纸独立持有颜色条目、顺序和矩阵', () => {
  const palette = JSON.parse(fixture('红蓝测试色卡'))
  const matrix = new Uint32Array([1])
  const pattern = createPattern({ width: 1, height: 1, palette, matrix })
  palette.colors[0].code = '新色号'
  palette.colors.reverse()
  palette.name = '新版'
  matrix[0] = 2
  const stats = countMaterials(pattern)
  assert.equal(getCell(pattern, 0, 0), 1)
  assert.equal(stats.paletteName, '红蓝测试色卡')
  assert.deepEqual(stats.materials.map(item => item.code), ['R'])
})

test('全空矩阵没有材料或用色', () => {
  const pattern = createPattern({ width: 2, height: 1, palette: redBlue, matrix: [0, 0] })
  assert.deepEqual(countMaterials(pattern), {
    paletteName: redBlue.name, materials: [], totalBeads: 0, actualColors: 0,
  })
})

test('恢复旧作品沿用已存矩阵，新作品往返保留转换模式、开关和源色簇数', () => {
  const saved = { width: 2, height: 2, palette: redBlue, matrix: [2, 1, 0, 2] }
  assert.equal(defaultSettings.mode, 'clusterOutline')
  assert.equal(defaultSettings.edgeEnhancement, false)
  const legacy = createPattern({ ...saved, params: { maxColors: 8 } })
  assert.deepEqual(legacy.params, {
    mode: 'classic', mergeRadius: 0.06, protectLines: true, edgeEnhancement: false,
    maxColors: 8, dither: false, cleanup: false, fixSpurs: false,
  })
  assert.deepEqual(legacy.matrix, saved.matrix)
  const olderClustered = createPattern({ ...saved, params: { mode: 'clusterOutline' } })
  assert.equal(olderClustered.params.edgeEnhancement, false)
  assert.deepEqual(olderClustered.matrix, saved.matrix)
  const params = { ...legacy.params, mode: 'clusterOutline', mergeRadius: 0.09, protectLines: false, edgeEnhancement: true, fixSpurs: true }
  const clustered = createPattern({ ...saved, params, sourceClusterCount: 5 })
  assert.deepEqual(createPattern(JSON.parse(JSON.stringify(clustered))), clustered)
  assert.equal(countMaterials(clustered).actualColors, 2)
  for (const update of [{ mode: 'unknown' }, { mergeRadius: 0.13 }, { protectLines: 'false' }, { edgeEnhancement: 'false' }, { fixSpurs: 'false' }]) {
    assert.throws(() => createPattern({ ...saved, params: { ...params, ...update } }))
  }
})

test('无效色卡指出对应条目或字段', () => {
  assert.throws(() => parsePaletteJson(fixture('无效色卡')), /第 2 项 colors\[1\]\.hex/)
  assert.throws(() => parsePaletteJson('{'), /JSON 语法/)
  assert.throws(() => validatePalette({ ...redBlue, colors: [] }), /colors.*至少包含一项/)
  assert.throws(() => validatePalette({ ...redBlue, colors: [redBlue.colors[0], redBlue.colors[0]] }),
    /colors\[1\]\.code.*第 1 项重复/)
  assert.throws(() => validatePalette({ ...redBlue, colors: [{ code: 1, hex: '#abc123' }] }), /colors\[0\]\.code/)
  assert.throws(() => validatePalette({ ...redBlue, colors: [{ ...redBlue.colors[0], name: 7 }] }), /colors\[0\]\.name/)
  for (const field of ['id', 'name', 'version']) {
    assert.throws(() => validatePalette({ ...redBlue, [field]: '  ' }), new RegExp(field))
  }
})

test('拒绝错误格数、长度以及越界或非整数索引', () => {
  const input = { width: 1, height: 1, palette: redBlue, matrix: [0] }
  for (const width of [0, 1.2, Infinity]) {
    assert.throws(() => createPattern({ ...input, width }), /宽和高/)
  }
  assert.throws(() => createPattern({ ...input, matrix: [1, 2] }), /矩阵长度/)
  for (const value of [-1, 3, 1.2, '1']) {
    assert.throws(() => createPattern({ ...input, matrix: [value] }), /matrix\[0\]/)
  }
})
