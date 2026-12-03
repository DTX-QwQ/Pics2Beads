import type { Pattern } from '../models/pattern'

export const defaultPitchMm = 2.6
export const cellSize = 32
export const canvasFont = '"Bead Chart Sans", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

export function fullSizeCm(width: number, height: number, pitchMm = defaultPitchMm): string {
  const cm = (cells: number) => Number((cells * pitchMm / 10).toFixed(2))
  return `${cm(width)} × ${cm(height)} cm`
}

function labelColor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(offset => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff'
}

/** The transform sets the grid origin. Matrix indices always refer to the pattern snapshot. */
export function paintGrid(context: CanvasRenderingContext2D, pattern: Pattern, showCodes: boolean) {
  const { width, height, matrix, palette } = pattern
  const w = width * cellSize
  const h = height * cellSize
  const inks = showCodes ? palette.colors.map(color => labelColor(color.hex)) : []
  context.save()
  context.fillStyle = '#fff'
  context.fillRect(0, 0, w, h)
  context.font = `600 13px ${canvasFont}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = matrix[y * width + x]
      const left = x * cellSize
      const top = y * cellSize
      if (index === 0) {
        // An empty peg stays distinguishable from a white bead.
        context.fillStyle = '#b8bac3'
        context.fillRect(left + cellSize / 2 - 1, top + cellSize / 2 - 1, 2, 2)
        continue
      }
      const color = palette.colors[index - 1]
      context.fillStyle = color.hex
      context.fillRect(left, top, cellSize, cellSize)
      if (showCodes) {
        context.fillStyle = inks[index - 1]
        context.fillText(color.code, left + cellSize / 2, top + cellSize / 2, cellSize - 4)
      }
    }
  }
  // A light and a dark edge keep adjacent cells visible across the entire palette.
  for (const [offset, ink] of [[-1, 'rgba(255,255,255,.55)'], [0, 'rgba(28,29,38,.35)']] as const) {
    context.fillStyle = ink
    for (let x = 1; x < width; x++) context.fillRect(x * cellSize + offset, 0, 1, h)
    for (let y = 1; y < height; y++) context.fillRect(0, y * cellSize + offset, w, 1)
  }
  context.strokeStyle = '#868491'
  context.lineWidth = 1
  context.strokeRect(0.5, 0.5, w - 1, h - 1)
  context.restore()
}

export function drawPatternPreview(canvas: HTMLCanvasElement, pattern: Pattern, showCodes = false): void {
  canvas.width = pattern.width * cellSize
  canvas.height = pattern.height * cellSize
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法绘制图纸，请检查浏览器是否支持 Canvas。')
  paintGrid(context, pattern, showCodes)
}
