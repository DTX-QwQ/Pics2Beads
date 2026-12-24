import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cellsToCm, cmToCells, fitsMatrix, fullSizeCm, occupiedGridSize, scaledGrid } from '../src/models/dimensions.ts'
import { countMaterials, createPattern, defaultSettings, getCell, parsePaletteJson, validatePalette } from '../src/models/pattern.ts'
import { applyPatternEdit, materialDeltaText, planColorReplacement, planStroke } from '../src/models/editing.ts'
import { anchoredView, cellAt, fitGrid, gridPoint, lassoCells, LassoSelection, toggleColorRegion, traceCells } from '../src/models/gridViewport.ts'

function fixture(name) {
  return readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')
}

const redBlue = parsePaletteJson(fixture('红蓝测试色卡'))

test('整图换色按色号替换所有匹配格，保留空格、同 HEX 的其他色号和用色上限', () => {
  const palette = { ...redBlue, colors: [...redBlue.colors, { code: '001', hex: '#FF0000' }] }
  const base = createPattern({ width: 3, height: 2, palette, matrix: [1, 2, 0, 1, 2, 1], params: { maxColors: 2 } })
  const edit = planColorReplacement(base, 1, 3)
  const swapped = applyPatternEdit(base, edit)
  assert.deepEqual(swapped.matrix, [3, 2, 0, 3, 2, 3])
  assert.equal(swapped.params.maxColors, 2)
  const merge = planColorReplacement(swapped, 2, 3)
  const merged = applyPatternEdit(swapped, merge)
  assert.deepEqual(merged.matrix, [3, 3, 0, 3, 3, 3])
  assert.deepEqual(countMaterials(merged).materials.map(m => [m.code, m.count]), [['001', 5]])
  assert.deepEqual(applyPatternEdit(merged, merge, true), swapped)
  assert.deepEqual(applyPatternEdit(swapped, edit, true), base)
  assert.deepEqual(planColorReplacement(swapped, 1, 2).cells, [])
  assert.deepEqual(planColorReplacement(base, 1, 1).cells, [])
  assert.throws(() => planColorReplacement(base, 0, 2), RangeError)
  assert.throws(() => planColorReplacement(base, 1, 4), RangeError)
})

test('删除色号只清空该索引的格子，保留同色值的其他豆子并可整次撤销', () => {
  const palette = { ...redBlue, colors: [...redBlue.colors, { code: 'R2', hex: '#FF0000' }] }
  const base = createPattern({ width: 3, height: 2, palette, matrix: [1, 3, 0, 2, 1, 1] })
  const edit = planColorReplacement(base, 1, 0)
  const cleared = applyPatternEdit(base, edit)
  assert.deepEqual(cleared.matrix, [0, 3, 0, 2, 0, 0])
  assert.equal(cleared.palette, base.palette)
  assert.equal(countMaterials(cleared).totalBeads, 2)
  assert.deepEqual(applyPatternEdit(cleared, edit, true), base)
  assert.throws(() => planColorReplacement(base, 1, -1), RangeError)
})

test('超限笔划与整图替换命中同一格时只记录一次', () => {
  const base = createPattern({ width: 2, height: 2, palette: redBlue, matrix: [1, 0, 1, 0], params: { maxColors: 1 } })
  const stroke = planStroke(base, new Set([0, 1]), 2).edit
  const edit = planColorReplacement(base, 1, 2, stroke)
  assert.equal(edit.cells.length, 3)
  const result = applyPatternEdit(base, edit)
  assert.deepEqual(result.matrix, [2, 2, 2, 0])
  assert.deepEqual(applyPatternEdit(result, edit, true), base)
})

test('放大和平移保持锚点，格线的右边与下边按下一格寻址', () => {
  const grid = { width: 4, height: 2 }
  const fit = fitGrid(grid, { width: 200, height: 120 })
  const anchor = { x: 78, y: 42 }, moved = { x: 51, y: 76 }
  const view = anchoredView(fit, anchor, moved, fit.cell * 2)
  assert.deepEqual(gridPoint(view, moved), gridPoint(fit, anchor))
  assert.deepEqual(cellAt(gridPoint(view, { x: view.left + view.cell, y: view.top + view.cell }), grid), { x: 1, y: 1 })
  assert.equal(cellAt(gridPoint(view, { x: view.left + 4 * view.cell, y: view.top }), grid), null)
})

test('指针按四邻域切换整块，可同时高亮多色及分离的同色块，不跨行首尾和斜角', () => {
  const matrix = [
    1, 1, 0, 2, 1,
    1, 0, 1, 2, 2,
    0, 1, 1, 0, 2,
  ]
  const pattern = createPattern({ width: 5, height: 3, palette: redBlue, matrix })
  const first = toggleColorRegion(pattern, 1, new Set())
  assert.deepEqual(first, new Set([0, 1, 5]))
  const both = toggleColorRegion(pattern, 11, first)
  assert.deepEqual(both, new Set([0, 1, 5, 7, 11, 12]))
  const multi = toggleColorRegion(pattern, 8, both)
  assert.deepEqual(multi, new Set([0, 1, 5, 7, 11, 12, 3, 8, 9, 14]))
  assert.equal(toggleColorRegion(pattern, 2, multi), multi)
  assert.deepEqual(toggleColorRegion(pattern, 14, multi), both)
  const remaining = toggleColorRegion(pattern, 5, multi)
  assert.deepEqual(remaining, new Set([7, 11, 12, 3, 8, 9, 14]))
  assert.equal(toggleColorRegion(pattern, 0, first).size, 0)
  assert.deepEqual(pattern.matrix, matrix)
})

test('普通选中色号后 Ctrl 点其他颜色累加，点已选色块只减去该块', () => {
  const pattern = createPattern({ width: 4, height: 2, palette: redBlue, matrix: [1, 2, 1, 0, 1, 2, 0, 1] })
  const added = toggleColorRegion(pattern, 1, 1)
  assert.deepEqual(added, new Set([0, 1, 2, 4, 5, 7]))
  assert.deepEqual(toggleColorRegion(pattern, 4, added), new Set([1, 2, 5, 7]))
  assert.deepEqual(toggleColorRegion(pattern, 4, 1), new Set([2, 7]))
  assert.deepEqual(toggleColorRegion(pattern, 1, 2), new Set())
})

test('指针按色号分块，同 HEX 不合并，单列长色块可以从中间选中和取消', () => {
  const palette = { ...redBlue, colors: [...redBlue.colors, { code: 'R2', hex: '#FF0000' }] }
  const pattern = createPattern({ width: 1, height: 20001, palette, matrix: [3, ...Array(20000).fill(1)] })
  const selected = toggleColorRegion(pattern, 10000, new Set())
  assert.equal(selected.size, 20000)
  assert.equal(selected.has(0), false)
  assert.equal(toggleColorRegion(pattern, 1, selected).size, 0)
})

test('稀疏笔划补全经过的格子，越界、折返和对角过格点均不会多画', () => {
  const grid = { width: 4, height: 3 }, cells = new Set()
  traceCells({ x: -10, y: 1.7 }, { x: 9, y: 1.7 }, grid, cells)
  traceCells({ x: 3.8, y: 1.7 }, { x: 0.2, y: 1.7 }, grid, cells)
  traceCells({ x: 4, y: -10 }, { x: 4, y: 5 }, grid, cells)
  assert.deepEqual([...cells], [4, 5, 6, 7])
  cells.clear()
  traceCells({ x: 2.5, y: 2.5 }, { x: -2.5, y: -2.5 }, grid, cells)
  assert.deepEqual([...cells], [10, 5, 0])
})

test('圈选保留起笔和全部手绘边，自动闭合边只按格心判定', () => {
  const start = { x: 0.8, y: 0.2 }
  const path = new LassoSelection({ width: 5, height: 5 }, start)
  assert.deepEqual(path.cells, new Set([0]))
  path.add({ x: 4.1, y: 0.2 })
  assert.deepEqual(path.cells, new Set([0, 1, 2, 3, 4]))
  path.add({ x: 4.1, y: 4.2 })
  assert.deepEqual(path.cells, new Set([0, 1, 2, 3, 4, 7, 8, 9, 13, 14, 19, 24]))
  path.add({ x: 0.8, y: 4.2 })
  // The implicit left edge passes through cells 5, 10 and 15, outside their centers.
  const all = Array.from({ length: 25 }, (_, i) => i)
  assert.deepEqual(path.cells, new Set(all.filter(i => ![5, 10, 15].includes(i))))
  path.add(start)
  assert.deepEqual(path.cells, new Set(all))
})

test('越界折返只保留实际经过的格子，临时填充不累积，整笔可撤销', () => {
  const base = createPattern({ width: 5, height: 5, palette: redBlue, matrix: Array(25).fill(1) })
  const path = new LassoSelection(base, { x: -2, y: 0.2 })
  assert.equal(path.cells.size, 0)
  const corner = { x: 4.1, y: 0.2 }
  path.add(corner)
  path.add({ x: 4.1, y: 6 })
  assert(path.cells.has(8))
  path.add(corner)
  assert.deepEqual(path.cells, new Set([0, 1, 2, 3, 4, 9, 14, 19, 24]))
  for (const color of [2, 0]) {
    const { edit } = planStroke(base, path.cells, color)
    assert.equal(edit.cells.length, 9)
    assert.deepEqual(applyPatternEdit(applyPatternEdit(base, edit), edit, true), base)
  }
})

test('圈选按格心填充，自动闭合凹形并裁剪越界部分', () => {
  const grid = { width: 4, height: 4 }
  const loop = [[-2, -2], [3, -2], [3, 1], [1, 1], [1, 3], [-2, 3]].map(([x, y]) => ({ x, y }))
  for (const points of [loop, [...loop].reverse()]) {
    assert.deepEqual(lassoCells(points, grid), new Set([0, 1, 2, 4, 8]))
  }
  assert.equal(lassoCells(loop.slice(0, 1), grid).size, 0)
  assert.equal(lassoCells([loop[0], loop[1], loop[0]], grid).size, 0)
})

test('自交圈选保留两个环，填充或擦除整圈只需一次撤销', () => {
  const base = createPattern({ width: 5, height: 4, palette: redBlue, matrix: Array(20).fill(1) })
  const loop = [[0, 0], [5, 4], [0, 4], [5, 0]].map(([x, y]) => ({ x, y }))
  const positions = lassoCells(loop, base)
  assert.deepEqual(positions, new Set([1, 2, 3, 7, 12, 16, 17, 18]))
  for (const color of [2, 0]) {
    const { edit } = planStroke(base, positions, color)
    const result = applyPatternEdit(base, edit)
    assert.equal(result.matrix.filter(index => index === color).length, 8)
    assert.deepEqual(applyPatternEdit(result, edit, true), base)
  }
})

test('整笔限色检查考虑原色消失，撤销和重做连同上限一起恢复', () => {
  const base = createPattern({ width: 2, height: 2, palette: redBlue, matrix: [1, 1, 0, 0], params: { maxColors: 1 } })
  assert.equal(planStroke(base, new Set([0, 1]), 2).requiredColors, 1)
  const { edit, requiredColors } = planStroke(base, new Set([0, 3]), 2)
  assert.equal(requiredColors, 2)
  edit.afterLimit = requiredColors
  const painted = applyPatternEdit(base, edit)
  assert.deepEqual(painted.matrix, [2, 1, 0, 2])
  assert.equal(materialDeltaText(base, edit, false), 'R −1 颗、B +2 颗')
  assert.equal(materialDeltaText(base, edit, true), 'R +1 颗、B −2 颗')
  assert.equal(painted.palette, base.palette)
  assert.equal(painted.params.maxColors, 2)
  const undone = applyPatternEdit(painted, edit, true)
  assert.deepEqual(undone, base)
  assert.deepEqual(applyPatternEdit(undone, edit), painted)
  assert.equal(planStroke(painted, new Set([0, 3]), 2).edit.cells.length, 0)
})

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

test('长边预设跟随裁剪方向，按宽度输入时仍固定列数', () => {
  const portrait = { width: 300, height: 400 }
  assert.deepEqual(scaledGrid({ width: 400, height: 300 }, 'longEdge', 52), { width: 52, height: 39 })
  assert.deepEqual(scaledGrid(portrait, 'longEdge', 52), { width: 39, height: 52 })
  assert.deepEqual(scaledGrid(portrait, 'width', 52), { width: 52, height: 69 })
})

test('拒绝无法容纳在 wasm32 连续内存中的色号矩阵', () => {
  assert.equal(fitsMatrix({ width: 104, height: 104 }), true)
  assert.equal(fitsMatrix({ width: 32768, height: 16384 }), false)
  assert.equal(fitsMatrix({ width: Number.MAX_SAFE_INTEGER, height: 1 }), false)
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
  assert.equal(defaultSettings.rotSpriteContour, false)
  assert.equal(defaultSettings.rotSpritePoints, false)
  const legacy = createPattern({ ...saved, params: { maxColors: 8 } })
  assert.deepEqual(legacy.params, {
    mode: 'classic', mergeRadius: 0.06, protectLines: true, edgeEnhancement: false,
    rotSpriteContour: false, rotSpritePoints: false,
    maxColors: 8, dither: false, cleanup: false, fixSpurs: false,
  })
  assert.deepEqual(legacy.matrix, saved.matrix)
  const olderClustered = createPattern({ ...saved, params: { mode: 'clusterOutline' } })
  assert.equal(olderClustered.params.edgeEnhancement, false)
  assert.deepEqual(olderClustered.matrix, saved.matrix)
  const params = { ...legacy.params, mode: 'clusterOutline', mergeRadius: 0.09, protectLines: false, edgeEnhancement: true,
    rotSpriteContour: true, rotSpritePoints: true, fixSpurs: true }
  const clustered = createPattern({ ...saved, params, sourceClusterCount: 5 })
  assert.deepEqual(createPattern(JSON.parse(JSON.stringify(clustered))), clustered)
  assert.equal(countMaterials(clustered).actualColors, 2)
  for (const update of [{ mode: 'unknown' }, { mergeRadius: 0.13 }, { protectLines: 'false' }, { edgeEnhancement: 'false' },
    { rotSpriteContour: 1 }, { rotSpritePoints: 'true' }, { fixSpurs: 'false' }]) {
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
