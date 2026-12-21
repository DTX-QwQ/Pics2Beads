export interface PaletteColor {
  readonly code: string
  readonly hex: string
  readonly name?: string
}

export interface Palette {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly colors: readonly PaletteColor[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} 应为非空字符串。`)
  }
  return value
}

/** Validate the entire card before returning an independent, ordered snapshot. */
export function validatePalette(value: unknown): Palette {
  if (!isRecord(value)) throw new Error('色卡应为 JSON 对象。')
  const id = requiredText(value.id, 'id')
  const name = requiredText(value.name, 'name')
  const version = requiredText(value.version, 'version')
  if (!Array.isArray(value.colors) || value.colors.length === 0) {
    throw new Error('colors 应为数组，且至少包含一项颜色。')
  }

  const firstEntry = new Map<string, number>()
  const colors = Array.from(value.colors, (entry: unknown, i): PaletteColor => {
    const field = `第 ${i + 1} 项 colors[${i}]`
    if (!isRecord(entry)) throw new Error(`${field} 应为对象。`)
    const code = requiredText(entry.code, `${field}.code`)
    const previous = firstEntry.get(code)
    if (previous !== undefined) {
      throw new Error(`${field}.code 的色号「${code}」与第 ${previous + 1} 项重复。`)
    }
    if (typeof entry.hex !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(entry.hex)) {
      throw new Error(`${field}.hex 应为 #RRGGBB 格式的六位十六进制颜色。`)
    }
    if (entry.name !== undefined && typeof entry.name !== 'string') {
      throw new Error(`${field}.name 应为字符串。`)
    }
    firstEntry.set(code, i)
    return Object.freeze(entry.name === undefined
      ? { code, hex: entry.hex }
      : { code, hex: entry.hex, name: entry.name })
  })
  return Object.freeze({ id, name, version, colors: Object.freeze(colors) })
}

export function parsePaletteJson(text: string): Palette {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('色卡文件的 JSON 语法有误，请检查引号、逗号与括号。')
  }
  return validatePalette(value)
}

export interface Pattern {
  readonly width: number
  readonly height: number
  readonly palette: Palette
  /** Rows start at the top left. Zero is empty, positive indices are one-based. */
  readonly matrix: readonly number[]
  readonly params: Readonly<ConversionSettings>
  readonly sourceClusterCount?: number
}

export interface ConversionSettings {
  mode: 'classic' | 'clusterOutline'
  mergeRadius: number
  protectLines: boolean
  edgeEnhancement: boolean
  rotSpriteContour: boolean
  rotSpritePoints: boolean
  fixSpurs: boolean
  maxColors: number | 'all'
  dither: boolean
  cleanup: boolean
}

export const defaultSettings: Readonly<ConversionSettings> = Object.freeze({
  mode: 'clusterOutline', mergeRadius: 0.06, protectLines: true, edgeEnhancement: false,
  rotSpriteContour: false, rotSpritePoints: false,
  maxColors: 32, dither: false, cleanup: false, fixSpurs: false,
})

function readSettings(value: unknown): Readonly<ConversionSettings> {
  if (value !== undefined && !isRecord(value)) throw new Error('作品转换参数无效。')
  // A saved matrix without a strategy predates cluster conversion.
  const params = { ...defaultSettings, mode: 'classic' as const, ...value }
  if (params.mode !== 'classic' && params.mode !== 'clusterOutline') throw new Error('作品转换模式无效。')
  if (!Number.isFinite(params.mergeRadius) || params.mergeRadius < 0.02 || params.mergeRadius > 0.12) {
    throw new Error('合并半径应在 0.02 至 0.12 之间。')
  }
  if (params.maxColors !== 'all' && (!Number.isSafeInteger(params.maxColors) || params.maxColors < 1)) {
    throw new Error('最多用色应为正整数或全色。')
  }
  if ([params.protectLines, params.edgeEnhancement, params.rotSpriteContour, params.rotSpritePoints,
    params.dither, params.cleanup, params.fixSpurs].some(v => typeof v !== 'boolean')) {
    throw new Error('作品转换开关应为布尔值。')
  }
  return Object.freeze(params)
}

export function createPattern(input: {
  width: number
  height: number
  palette: Palette
  matrix: ArrayLike<number>
  params?: Partial<ConversionSettings>
  sourceClusterCount?: number
}): Pattern {
  const { width, height } = input
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
    throw new Error('图纸的宽和高应为正整数格数。')
  }
  const size = width * height
  if (!Number.isSafeInteger(size) || input.matrix?.length !== size) {
    throw new Error('矩阵长度应等于图纸宽度乘以高度。')
  }

  const palette = validatePalette(input.palette)
  const matrix = Array.from(input.matrix, (value, i) => {
    if (!Number.isInteger(value) || value < 0 || value > palette.colors.length) {
      const position = `第 ${Math.floor(i / width) + 1} 行第 ${i % width + 1} 列`
      throw new Error(`${position}的色卡索引无效，matrix[${i}] 应为 0 到 ${palette.colors.length} 之间的整数。`)
    }
    return value
  })
  const params = readSettings(input.params)
  const sourceClusterCount = input.sourceClusterCount
  if (sourceClusterCount !== undefined && (!Number.isSafeInteger(sourceClusterCount) || sourceClusterCount < 0)) {
    throw new Error('源色簇数应为非负整数。')
  }
  return Object.freeze({ width, height, palette, matrix: Object.freeze(matrix), params, sourceClusterCount })
}

export function getCell(pattern: Pattern, x: number, y: number): number {
  if (!Number.isInteger(x) || x < 0 || x >= pattern.width
      || !Number.isInteger(y) || y < 0 || y >= pattern.height) {
    throw new RangeError('坐标超出图纸范围或不是整数。')
  }
  return pattern.matrix[y * pattern.width + x]
}

export interface Material extends PaletteColor {
  readonly index: number
  readonly count: number
}

export function countMaterials(pattern: Pattern) {
  const counts = new Array<number>(pattern.palette.colors.length + 1).fill(0)
  for (const index of pattern.matrix) counts[index]++

  const materials: Material[] = []
  let totalBeads = 0
  for (const [i, color] of pattern.palette.colors.entries()) {
    const index = i + 1
    const count = counts[index]
    if (count === 0) continue
    materials.push({ ...color, index, count })
    totalBeads += count
  }
  return { paletteName: pattern.palette.name, materials, totalBeads, actualColors: materials.length }
}
