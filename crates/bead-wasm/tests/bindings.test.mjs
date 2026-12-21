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

const settings = { mode: 'clusterOutline', mergeRadius: 0.06, protectLines: true, maxColors: 32, dither: false, cleanup: false }

test('颜色错误.jpg 的蓝灰帽身和浅粉内耳在 MARD 221 中保留各自的色调', async t => {
  const { colors } = JSON.parse(await readFile(new URL('../../../src/data/mard-221.json', import.meta.url), 'utf8'))
  const palette = Uint8Array.from(colors.flatMap(({ hex }) => [...Buffer.from(hex.slice(1), 'hex')]))
  // Flat interior samples from the hood, inner ear, cheek and background, plus
  // the exact warm M10 swatch to distinguish a real pink from the blue-gray.
  const samples = ['B3B8CB', 'FFEAFB', 'FEC5CE', 'FFFFFF', 'C4B3BB']
  const pixels = Uint8Array.from(samples.flatMap(hex => [...Buffer.from(hex, 'hex'), 255]))
  const image = new BeadImage(samples.length, 1, pixels)
  t.after(() => image.free())
  for (const mode of ['classic', 'clusterOutline']) {
    // Crop each swatch separately to test palette matching independently of
    // how cluster mode merges colors in the artificial strip.
    const codes = samples.map((_, x) => {
      const result = image.convertPattern(1, 1, palette, { ...settings, mode }, Float64Array.of(x, 0, 1, 1))
      try {
        return colors[result.takeMatrix()[0] - 1].code
      } finally {
        result.free()
      }
    })
    assert.deepEqual(codes, ['D11', 'E17', 'F22', 'H1', 'M10'], mode)
  }
})

test('同一张原图开关边缘增强，保留中段变细的蓝线', t => {
  const white = [255, 255, 255]
  const blue = [0, 0, 128]
  const width = 40
  const height = 24
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const line = x >= 16 && x <= 23 ? y === 11 : y >= 10 && y <= 12
      pixels.set([...(line ? blue : white), 255], 4 * (y * width + x))
    }
  }
  const image = new BeadImage(width, height, pixels)
  t.after(() => image.free())
  const palette = Uint8Array.of(...white, ...blue)
  const crop = Float64Array.of(0, 0, width, height)
  const run = config => {
    const pattern = image.convertPattern(5, 3, palette, { ...settings, protectLines: false, ...config }, crop)
    try {
      return pattern.takeMatrix()
    } finally {
      pattern.free()
    }
  }
  const blank = new Uint32Array(15).fill(1)
  assert.deepEqual(run({}), blank)
  assert.deepEqual(run({ edgeEnhancement: true }), blank.slice().fill(2, 5, 10))
  assert.deepEqual(run({ rotSpriteContour: true }), blank.slice().fill(2, 5, 10))
  assert.deepEqual(run({ edgeEnhancement: false }), blank)
})

test('共享原图切换策略、取回源簇统计并支持小数裁剪与可用色号', t => {
  const image = new BeadImage(2, 2, rgba)
  t.after(() => image.free())
  const crop = Float64Array.of(0, 0, 2, 2)
  const run = (config, region = crop) => {
    const result = image.convertPattern(2, 2, rgb, config, region)
    try {
      return [result.sourceClusterCount, result.takeMatrix()]
    } finally {
      result.free()
    }
  }
  assert.deepEqual(run(settings), [2, Uint32Array.of(1, 2, 0, 2)])
  assert.deepEqual(run({ ...settings, edgeEnhancement: false }), run(settings))
  assert.deepEqual(run({ ...settings, fixSpurs: false }), run(settings))
  assert.deepEqual(run({ ...settings, rotSpriteContour: false, rotSpritePoints: false }), run(settings))
  assert.throws(() => run({ ...settings, fixSpurs: 'false' }), /修整边缘毛刺/)
  assert.deepEqual(run({ ...settings, edgeEnhancement: true }), [2, Uint32Array.of(1, 2, 0, 2)])
  assert.deepEqual(run({ ...settings, mode: 'classic' }), [undefined, Uint32Array.of(1, 2, 0, 2)])
  assert.deepEqual(run(settings, Float64Array.of(1, 0.25, 1, 1.5)), [1, Uint32Array.of(2, 2, 2, 2)])
  assert.deepEqual(run({ ...settings, availableIndices: Uint32Array.of(2) }), [2, Uint32Array.of(2, 2, 0, 2)])
  assert.throws(() => run({ ...settings, availableIndices: Uint32Array.of(3) }), /色号|索引/)
  assert.throws(() => run({ ...settings, mode: 'unknown' }), /模式/)
  assert.throws(() => run({ ...settings, protectLines: 1 }), /保护细线/)
  for (const edgeEnhancement of [1, 'false', null]) {
    assert.throws(() => run({ ...settings, edgeEnhancement }), /边缘增强/)
    assert.throws(() => run({ ...settings, rotSpriteContour: edgeEnhancement }), /RotSprite 轮廓/)
    assert.throws(() => run({ ...settings, rotSpritePoints: edgeEnhancement }), /RotSprite 单点恢复/)
  }
  for (const mergeRadius of [0, 0.13, NaN]) {
    assert.throws(() => run({ ...settings, mergeRadius }), /半径/)
  }
  assert.throws(() => run(settings, Float64Array.of(0, 1)), /裁剪/)
})

test('两套模式的 16 + 8 种组合独立处理折线和跨格高光，复用同一份原图', t => {
  const size = 64
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dot = x >= 30 && x < 34 && y >= 30 && y < 34
      const bend = (x <= 19 && y === 11) || (x === 19 && y >= 11 && y <= 23)
      const v = dot || bend ? 255 : 0
      pixels.set([v, v, v, 255], 4 * (y * size + x))
    }
  }
  const image = new BeadImage(size, size, pixels)
  t.after(() => image.free())
  const palette = Uint8Array.of(0, 0, 0, 160, 160, 160, 255, 255, 255)
  for (const mode of ['clusterOutline', 'classic']) {
    for (let choice = 0; choice < (mode === 'classic' ? 8 : 16); choice++) {
      const options = {
        ...settings, mode, maxColors: 2, edgeEnhancement: !!(choice & 1), rotSpriteContour: !!(choice & 2),
        rotSpritePoints: !!(choice & 4), protectLines: !!(choice & 8), cleanup: true, fixSpurs: true,
        availableIndices: Uint32Array.of(3, 1),
      }
      const render = flags => {
        const result = image.convertPattern(8, 8, palette, flags, Float64Array.of(0, 0, size, size))
        try { return result.takeMatrix() } finally { result.free() }
      }
      const m = render(options)
      assert.deepEqual(m, render(options))
      assert.ok(m.every(i => i === 1 || i === 3))
      assert.equal(m.slice(24).filter(i => i === 3).length, Number(options.rotSpritePoints))
      if (options.rotSpriteContour) assert.equal(m[10], 3)
      if (mode === 'classic') assert.deepEqual(m, render({ ...options, protectLines: true }))
      assert.deepEqual(render({ ...options, maxColors: 1 }), new Uint32Array(64).fill(1))
    }
  }
})
