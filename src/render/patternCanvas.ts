import type { Pattern } from '../models/pattern'
import type { Grid } from '../models/dimensions'
import type { CropRegion } from '../workers/messages'

export { defaultPitchMm, fullSizeCm } from '../models/dimensions'
export const cellSize = 32
export const canvasFont = '"Bead Chart Sans", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

let checkerboard: CanvasPattern | string | undefined

function transparencyFill(context: CanvasRenderingContext2D) {
  const tile = context.canvas.ownerDocument.createElement('canvas')
  tile.width = tile.height = 16
  const pen = tile.getContext('2d')
  if (!pen) return '#fff'
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 16, 16)
  pen.fillStyle = '#e4e3e9'
  pen.fillRect(0, 0, 8, 8)
  pen.fillRect(8, 8, 8, 8)
  return context.createPattern(tile, 'repeat') ?? '#fff'
}

/** The editor already translated the origin to the top left of the sheet. */
export function paintOriginal(context: CanvasRenderingContext2D, grid: Grid, cell: number,
  { image, crop }: { image: HTMLImageElement; crop: CropRegion }) {
  // Both axes follow the sampled grid, including rounding and unlocked aspect ratios.
  const width = grid.width * cell, height = grid.height * cell
  context.save()
  checkerboard ??= transparencyFill(context)
  context.fillStyle = checkerboard
  context.fillRect(0, 0, width, height)
  context.imageSmoothingEnabled = Math.min(width / crop.width, height / crop.height) < 3
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
  context.restore()
}

export function labelColor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(offset => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff'
}

interface GridWindow {
  x0: number; x1: number; y0: number; y1: number
}

type Highlight = { cellPixels: number } & ({ index: number } | { positions: ReadonlySet<number> })

/** The editor can draw just its visible cells. Exports use the whole committed matrix. */
export function paintGrid(context: CanvasRenderingContext2D, pattern: Pattern, showCodes: boolean, majorGridLines = false,
  visible?: GridWindow, stroke?: { positions: ReadonlySet<number>; color: number },
  highlight?: Highlight) {
  const { width, height, matrix, palette } = pattern
  const { x0, x1, y0, y1 } = visible ?? { x0: 0, x1: width, y0: 0, y1: height }
  const w = width * cellSize
  const h = height * cellSize
  const inks = showCodes ? palette.colors.map(color => labelColor(color.hex)) : []
  const outline = highlight ? new Path2D() : null
  const indexAt = (position: number) => stroke?.positions.has(position) ? stroke.color : matrix[position]
  const selected = highlight && ('index' in highlight
    ? (position: number) => indexAt(position) === highlight.index
    : (position: number) => highlight.positions.has(position))
  function edge(x: number, y: number, endX: number, endY: number) {
    outline!.moveTo(x, y)
    outline!.lineTo(endX, endY)
  }
  context.save()
  context.fillStyle = '#fff'
  context.fillRect(0, 0, w, h)
  context.font = `600 13px ${canvasFont}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const position = y * width + x
      const index = indexAt(position)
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
      if (selected?.(position)) {
        const right = left + cellSize, bottom = top + cellSize
        if (x === 0 || !selected(position - 1)) edge(left, top, left, bottom)
        if (x === width - 1 || !selected(position + 1)) edge(right, top, right, bottom)
        if (y === 0 || !selected(position - width)) edge(left, top, right, top)
        if (y === height - 1 || !selected(position + width)) edge(left, bottom, right, bottom)
      }
      if (showCodes) {
        context.fillStyle = inks[index - 1]
        context.fillText(color.code, left + cellSize / 2, top + cellSize / 2, cellSize - 4)
      }
    }
  }
  // A light and a dark edge keep adjacent cells visible across the entire palette.
  for (const [offset, ink] of [[-1, 'rgba(255,255,255,.55)'], [0, 'rgba(28,29,38,.35)']] as const) {
    context.fillStyle = ink
    for (let x = Math.max(1, x0); x < Math.min(width, x1 + 1); x++) context.fillRect(x * cellSize + offset, 0, 1, h)
    for (let y = Math.max(1, y0); y < Math.min(height, y1 + 1); y++) context.fillRect(0, y * cellSize + offset, w, 1)
  }
  if (majorGridLines) {
    // A light casing around a dark core remains legible over both black and white beads.
    for (const [thickness, ink] of [[4, '#ffffffcc'], [2, '#393b48']] as const) {
      context.fillStyle = ink
      for (let x = Math.max(5, Math.ceil(x0 / 5) * 5); x < Math.min(width, x1 + 1); x += 5) context.fillRect(x * cellSize - thickness / 2, 0, thickness, h)
      for (let y = Math.max(5, Math.ceil(y0 / 5) * 5); y < Math.min(height, y1 + 1); y += 5) context.fillRect(0, y * cellSize - thickness / 2, w, thickness)
    }
  }
  context.strokeStyle = '#868491'
  context.lineWidth = 1
  context.strokeRect(0.5, 0.5, w - 1, h - 1)
  if (outline && highlight) {
    // Keep the luminous rim legible at fit-to-screen and at individual bead scale.
    const unit = cellSize / highlight.cellPixels
    const rim = Math.min(3.5, highlight.cellPixels * 0.48)
    context.lineCap = 'round'
    context.strokeStyle = '#277dc3'
    context.lineWidth = rim * unit
    context.shadowColor = '#64bdff'
    context.shadowBlur = rim * 1.4 * unit * context.getTransform().a
    context.stroke(outline)
    context.shadowBlur = 0
    context.lineWidth *= 0.42
    context.strokeStyle = '#fff'
    context.stroke(outline)
  }
  context.restore()
}

export function drawPatternPreview(canvas: HTMLCanvasElement, pattern: Pattern, showCodes = false, majorGridLines = false): void {
  const width = pattern.width * cellSize, height = pattern.height * cellSize
  // A review thumbnail fits a 300 CSS-pixel panel. Avoid allocating a print-sized bitmap for it.
  const scale = showCodes ? 1 : Math.min(1, 1200 / width, 600 / height)
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法绘制图纸，请检查浏览器是否支持 Canvas。')
  context.scale(canvas.width / width, canvas.height / height)
  paintGrid(context, pattern, showCodes, majorGridLines)
}
