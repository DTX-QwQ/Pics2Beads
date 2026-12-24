import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runnerImport } from 'vite'
import { countMaterials } from '../src/models/pattern.ts'

const { module: { parseSavedWork, readWorkFile } } = await runnerImport('./src/platform/workFile.ts')
const { module: { validCrop, saveCurrentWork } } = await runnerImport('./src/platform/currentWork.ts')
const { module: { cellSize, paintGrid, paintOriginal } } = await runnerImport('./src/render/patternCanvas.ts')

function fixture(name) {
  const file = name + '.pics2beads.json'
  return new File([readFileSync(new URL('./fixtures/' + file, import.meta.url))], file)
}

test('缺格距的旧作品沿用原格数、色卡、编辑矩阵和原图，确认同一格距也能消除估算标记', async () => {
  const work = await readWorkFile(fixture('旧版无格距'))
  assert.deepEqual([work.pattern.width, work.pattern.height], [2, 2])
  assert.deepEqual(work.pattern.matrix, [1, 2, 1, 2])
  assert.equal(work.pattern.params.mode, 'classic')
  assert.equal(work.pattern.params.rotSpriteContour, false)
  assert.equal(work.pattern.params.rotSpritePoints, false)
  assert.equal(work.sizeAnchor, 'width')
  assert.equal(work.pattern.params.maxColors, 8)
  assert.equal(work.edited, true)
  assert.equal(work.pitchEstimated, true)
  assert.equal(work.pitchMm, 2.6)
  assert.equal(work.file.name, '一个空格.png')
  assert.deepEqual(Buffer.from(await work.file.arrayBuffer()), readFileSync(new URL('./fixtures/一个空格.png', import.meta.url)))
  const corrected = parseSavedWork({
    schemaVersion: 1, pattern: work.pattern, source: work.file, edited: true, pitchMm: 2.6, sizeAnchor: 'longEdge',
  })
  assert.equal(corrected.sizeAnchor, 'longEdge')
  assert.equal(corrected.pitchEstimated, false)
  assert.deepEqual(corrected.pattern, work.pattern)
})

test('两种模式的 24 种菜单组合随手工矩阵保存，面积均色保留之前的细线选项', async () => {
  const saved = JSON.parse(await fixture('旧版无格距').text())
  for (const mode of ['classic', 'clusterOutline']) {
    for (let edge = 0; edge < 4; edge++) {
      for (let detail = 0; detail < (mode === 'classic' ? 2 : 4); detail++) {
        const params = { mode, edgeEnhancement: !!(edge & 1), rotSpriteContour: !!(edge & 2),
          protectLines: mode === 'classic' || !!(detail & 2), rotSpritePoints: !!(detail & 1) }
        const data = { ...saved, pattern: { ...saved.pattern, params } }
        const work = await readWorkFile(new File([JSON.stringify(data)], 'effects.pics2beads.json'))
        for (const [key, value] of Object.entries(params)) assert.equal(work.pattern.params[key], value)
        assert.equal(work.edited, true)
        assert.deepEqual(work.pattern.matrix, saved.pattern.matrix)
        assert.deepEqual(work.pattern.palette, saved.pattern.palette)
      }
    }
  }
})

test('相同 id 和版本的倒序色卡按作品内的顺序计数', async () => {
  const { pattern, pitchMm, pitchEstimated } = await readWorkFile(fixture('色卡倒序'))
  assert.deepEqual(pattern.matrix, [1, 2, 0, 2])
  assert.deepEqual(countMaterials(pattern).materials.map(m => [m.code, m.count]), [['B', 1], ['R', 2]])
  assert.equal(pitchMm, 5)
  assert.equal(pitchEstimated, false)
})

test('拒绝错误的版本、尺寸、矩阵、参数、色卡、原图编码和无效 JSON', async () => {
  await assert.rejects(readWorkFile(fixture('矩阵越界')), /第 1 行第 2 列/)
  await assert.rejects(readWorkFile(new File(['{'], 'bad.json')), /JSON/)
  const work = JSON.parse(await fixture('旧版无格距').text())
  for (const fields of [
    { schemaVersion: 2 }, { schemaVersion: '1' }, { pitchMm: null }, { pitchMm: 0 },
    { aspectLocked: 1 }, { sizeAnchor: 'shortEdge' }, { edited: 'false' }, { source: null }, { source: { ...work.source, base64: '???' } },
  ]) {
    assert.throws(() => parseSavedWork({ ...work, ...fields }))
  }
  for (const fields of [
    { width: 2.5 }, { height: 0 }, { matrix: [1] }, { matrix: [1, 2, 3, 4] },
    { matrix: { 0: 1, 1: 2, 2: 0, 3: 1, length: 4 } }, { params: { fixSpurs: 1 } },
    { palette: { ...work.pattern.palette, colors: [] } },
  ]) {
    assert.throws(() => parseSavedWork({ ...work, pattern: { ...work.pattern, ...fields } }))
  }
})

test('裁剪区以解码后的原图为界，允许小数像素', () => {
  const image = { width: 400, height: 300 }
  const crop = { x: 100.5, y: 20, width: 299.5, height: 280 }
  assert.ok(validCrop(crop, image))
  for (const fields of [{ x: -1 }, { y: 21 }, { height: 0 }, { width: 300 }, { x: '1' }]) {
    assert.equal(validCrop({ ...crop, ...fields }, image), false)
  }
})

test('原图对照沿用图纸原点和每格显示大小，小数裁剪与解锁比例均铺满相同区域', () => {
  const image = { naturalWidth: 400, naturalHeight: 300 }
  const draws = []
  const ctx = {
    canvas: { ownerDocument: { createElement: () => ({ getContext: () => ctx }) } },
    save() {}, restore() {}, fillRect() {}, createPattern: () => ({}),
    drawImage: (...args) => draws.push(args),
  }

  const full = { x: 0, y: 0, width: 400, height: 300 }
  const crop = { x: 80.25, y: 30.5, width: 260.5, height: 215.75 }
  paintOriginal(ctx, { width: 52, height: 39 }, 8, { image, crop: full })
  paintOriginal(ctx, { width: 29, height: 16 }, 12.5, { image, crop })
  paintOriginal(ctx, { width: 29, height: 16 }, 32, { image, crop })
  assert.deepEqual(draws, [
    [image, 0, 0, 400, 300, 0, 0, 416, 312],
    [image, 80.25, 30.5, 260.5, 215.75, 0, 0, 362.5, 200],
    [image, 80.25, 30.5, 260.5, 215.75, 0, 0, 928, 512],
  ])
})

test('相邻异色块只画选区外轮廓，取消其中一块后恢复公共边，放大裁切不加边', async t => {
  const { pattern } = await readWorkFile(fixture('旧版无格距'))
  const edges = []
  const previous = globalThis.Path2D
  globalThis.Path2D = class {
    moveTo(x, y) { this.start = [x / cellSize, y / cellSize] }
    lineTo(x, y) { edges.push([...this.start, x / cellSize, y / cellSize]) }
  }
  t.after(() => {
    if (previous === undefined) delete globalThis.Path2D
    else globalThis.Path2D = previous
  })
  const ctx = {
    save() {}, restore() {}, fillRect() {}, strokeRect() {}, stroke() {}, getTransform: () => ({ a: 1 }),
  }
  function outline(positions, visible) {
    edges.length = 0
    paintGrid(ctx, pattern, false, false, visible, undefined, { cellPixels: 32, positions: new Set(positions) })
    return edges
  }
  assert.equal(outline([0, 1, 2, 3]).length, 8)
  assert.ok(edges.every(([x, y, x2, y2]) => x === x2 ? x !== 1 : y === y2 && y !== 1))
  assert.deepEqual(outline([0, 1, 2, 3], { x0: 0, x1: 1, y0: 0, y1: 1 }), [[0, 0, 0, 1], [0, 0, 1, 0]])
  assert.deepEqual(outline([0, 2]).filter(([x, , x2]) => x === 1 && x2 === 1), [[1, 0, 1, 1], [1, 1, 1, 2]])
})

test('数据库延迟打开时跳过过期存档，最新写入和退出清除按顺序提交', async t => {
  const calls = []
  const tx = {
    objectStore: () => ({
      put: (work, key) => calls.push([key, work.pitchMm]),
      delete: key => calls.push(['delete', key]),
    }),
    commit: () => calls.push('commit'),
  }
  const db = { transaction: () => tx, close() {} }
  const request = { result: db }
  const previous = globalThis.indexedDB
  globalThis.indexedDB = { open: () => request }
  t.after(() => {
    db.onversionchange?.()
    if (previous === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = previous
  })

  let version = 1
  const first = saveCurrentWork({ pitchMm: 2.6 }, () => version === 1)
  version++
  const last = saveCurrentWork({ pitchMm: 5 }, () => version === 2)
  request.onsuccess()
  await first
  assert.deepEqual(calls, [['current', 5], 'commit'])
  assert.equal(await Promise.race([last, Promise.resolve('pending')]), 'pending')
  tx.oncomplete()
  await last

  const stale = saveCurrentWork({ pitchMm: 3 }, () => version === 2)
  version++
  const exit = saveCurrentWork(null, () => version === 3)
  await stale
  assert.deepEqual(calls, [['current', 5], 'commit', ['delete', 'current'], 'commit'])
  assert.equal(await Promise.race([exit, Promise.resolve('pending')]), 'pending')
  tx.oncomplete()
  await exit
  await saveCurrentWork(null, () => false)
  assert.equal(calls.length, 4)
})
