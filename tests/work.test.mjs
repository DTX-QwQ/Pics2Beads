import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runnerImport } from 'vite'
import { countMaterials } from '../src/models/pattern.ts'

const { module: { parseSavedWork, readWorkFile } } = await runnerImport('./src/platform/workFile.ts')
const { module: { validCrop, saveCurrentWork } } = await runnerImport('./src/platform/currentWork.ts')

function fixture(name) {
  const file = name + '.pics2beads.json'
  return new File([readFileSync(new URL('./fixtures/' + file, import.meta.url))], file)
}

test('缺格距的旧作品沿用原格数、色卡、编辑矩阵和原图，确认同一格距也能消除估算标记', async () => {
  const work = await readWorkFile(fixture('旧版无格距'))
  assert.deepEqual([work.pattern.width, work.pattern.height], [2, 2])
  assert.deepEqual(work.pattern.matrix, [1, 2, 1, 2])
  assert.equal(work.pattern.params.mode, 'classic')
  assert.equal(work.pattern.params.maxColors, 8)
  assert.equal(work.edited, true)
  assert.equal(work.pitchEstimated, true)
  assert.equal(work.pitchMm, 2.6)
  assert.equal(work.file.name, '一个空格.png')
  assert.deepEqual(Buffer.from(await work.file.arrayBuffer()), readFileSync(new URL('./fixtures/一个空格.png', import.meta.url)))
  const corrected = parseSavedWork({
    schemaVersion: 1, pattern: work.pattern, source: work.file, edited: true, pitchMm: 2.6,
  })
  assert.equal(corrected.pitchEstimated, false)
  assert.deepEqual(corrected.pattern, work.pattern)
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
    { aspectLocked: 1 }, { edited: 'false' }, { source: null }, { source: { ...work.source, base64: '???' } },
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

test('数据库延迟打开时跳过过期存档，最新写入立即请求提交并等待完成', async t => {
  const calls = []
  const tx = {
    objectStore: () => ({ put: (work, key) => calls.push([key, work.pitchMm]) }),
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
})
