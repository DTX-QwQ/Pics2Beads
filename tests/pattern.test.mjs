import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { countMaterials, createPattern, getCell, parsePaletteJson, validatePalette } from '../src/models/pattern.ts'

function fixture(name) {
  return readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')
}

const redBlue = parsePaletteJson(fixture('红蓝测试色卡'))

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
