import type { ConversionSettings, Pattern } from './pattern'

export type EditorTool = 'pointer' | 'brush' | 'eraser' | 'picker' | 'pan'
type ColorLimit = ConversionSettings['maxColors']

export interface CellChange {
  position: number
  before: number
  after: number
}

export interface PatternEdit {
  cells: CellChange[]
  beforeLimit: ColorLimit
  afterLimit: ColorLimit
}

/** Decide the limit from the finished stroke, including colors it completely removes. */
export function planStroke(pattern: Pattern, positions: ReadonlySet<number>, color: number) {
  if (!Number.isInteger(color) || color < 0 || color > pattern.palette.colors.length) {
    throw new RangeError('画笔色号超出当前图纸色卡。')
  }
  const cells: CellChange[] = []
  const used = new Set<number>()
  for (let position = 0; position < pattern.matrix.length; position++) {
    const before = pattern.matrix[position]
    const after = positions.has(position) ? color : before
    if (before !== after) cells.push({ position, before, after })
    if (after !== 0) used.add(after)
  }
  const limit = pattern.params.maxColors
  return { edit: { cells, beforeLimit: limit, afterLimit: limit }, requiredColors: used.size }
}

/** Replace a color throughout the sheet. A target of zero leaves its cells empty. */
export function planColorReplacement(pattern: Pattern, from: number, to: number, stroke?: PatternEdit): PatternEdit {
  const limit = pattern.palette.colors.length
  if (!Number.isInteger(from) || from < 1 || from > limit || !Number.isInteger(to) || to < 0 || to > limit) {
    throw new RangeError('替换色号应来自当前图纸的色卡。')
  }
  // Cells already covered by the global replacement must only appear once in undo history.
  const cells = stroke?.cells.filter(change => change.before !== from) ?? []
  if (from !== to) {
    pattern.matrix.forEach((before, position) => {
      if (before === from) cells.push({ position, before, after: to })
    })
  }
  return { cells, beforeLimit: pattern.params.maxColors, afterLimit: pattern.params.maxColors }
}

export function applyPatternEdit(pattern: Pattern, edit: PatternEdit, undo = false): Pattern {
  const matrix = pattern.matrix.slice()
  for (const change of edit.cells) matrix[change.position] = undo ? change.before : change.after
  const maxColors = undo ? edit.beforeLimit : edit.afterLimit
  const params = maxColors === pattern.params.maxColors ? pattern.params : Object.freeze({ ...pattern.params, maxColors })
  return Object.freeze({ ...pattern, matrix: Object.freeze(matrix), params })
}

export function materialDeltaText(pattern: Pattern, edit: PatternEdit, undo: boolean): string {
  const deltas = new Map<number, number>()
  const direction = undo ? -1 : 1
  for (const { before, after } of edit.cells) {
    if (before) deltas.set(before, (deltas.get(before) ?? 0) - direction)
    if (after) deltas.set(after, (deltas.get(after) ?? 0) + direction)
  }
  return Array.from(deltas).filter(([, delta]) => delta !== 0).map(([index, delta]) =>
    `${pattern.palette.colors[index - 1].code} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} 颗`).join('、')
}
