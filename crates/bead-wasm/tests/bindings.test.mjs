import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import init, { BeadImage, matchesRgbaSize } from '../../../public/wasm/bead_wasm.js'

await init({ module_or_path: await readFile(new URL('../../../public/wasm/bead_wasm_bg.wasm', import.meta.url)) })
const rgba = Uint8Array.of(255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0, 0, 0, 255, 255)
const rgb = Uint8Array.of(255, 0, 0, 0, 0, 255)

test('原图宽高及字节数不会被 wasm32 的整数转换截断', () => {
  assert.equal(matchesRgbaSize(2, 2, 16), true)
  for (const width of [0, -1, 2.5, Infinity, NaN, 2 ** 32 + 2]) {
    assert.equal(matchesRgbaSize(width, 2, 16), false)
    assert.throws(() => new BeadImage(width, 2, rgba), /原图宽度/)
  }
  assert.equal(matchesRgbaSize(2, 2, 16.5), false)
  assert.equal(matchesRgbaSize(2, 2, 2 ** 32 + 16), false)
  assert.throws(() => new BeadImage(2, 2, rgba.subarray(1)), /RGBA 长度/)
})

test('同一原图反复转换，矩阵保留原色卡索引、空格和按行顺序', t => {
  const image = new BeadImage(2, 2, rgba)
  t.after(() => image.free())
  const expected = Uint32Array.of(1, 2, 0, 2)
  for (const limit of [undefined, 32, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(image.convert(2, 2, rgb, false, false, limit), expected)
  }
  assert.deepEqual(image.convert(2, 2, rgb, false, false, 1), Uint32Array.of(2, 2, 0, 2))
})

test('绑定为无效尺寸、RGB 长度、色数和开关返回可读错误', t => {
  const image = new BeadImage(2, 2, rgba)
  t.after(() => image.free())
  assert.throws(() => image.convert(0, 2, rgb, false, false), /图纸宽度/)
  assert.throws(() => image.convert(2, 1.5, rgb, false, false), /图纸高度/)
  assert.throws(() => image.convert(2, 2, rgb.subarray(1), false, false), /RGB 数组长度/)
  assert.throws(() => image.convert(2, 2, rgb.subarray(0, 0), false, false), /至少.*色号/)
  for (const limit of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => image.convert(2, 2, rgb, false, false, limit), /最多用色/)
  }
  assert.throws(() => image.convert(2, 2, rgb, 'false', false), /抖动/)
  assert.throws(() => image.convert(2, 2, rgb, false, 7), /清理/)
})
