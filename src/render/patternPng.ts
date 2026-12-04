import { countMaterials, type Pattern } from '../models/pattern'
import { occupiedGridSize } from '../models/dimensions'
import { saveFile } from '../platform/browser'
import { canvasFont, cellSize, defaultPitchMm, fullSizeCm, paintGrid } from './patternCanvas'

const margin = 36
const axis = 32
const bodyFont = `18px ${canvasFont}`
const countFormat = new Intl.NumberFormat('zh-CN')

function wrapText(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const char of text) {
    if (char === '\n' || (line && context.measureText(line + char).width > width)) {
      lines.push(line)
      line = ''
    }
    if (char !== '\n') line += char
  }
  lines.push(line)
  return lines
}

function drawSheet(canvas: HTMLCanvasElement, pattern: Pattern, pitchMm: number, majorGridLines: boolean) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法创建 PNG 画布。')

  const { materials, totalBeads, actualColors, paletteName } = countMaterials(pattern)
  const gridWidth = pattern.width * cellSize
  const gridHeight = pattern.height * cellSize
  const sheetWidth = Math.max(640, 2 * margin + axis + gridWidth)
  const innerWidth = sheetWidth - 2 * margin
  const gridLeft = Math.round((sheetWidth - gridWidth + axis) / 2)
  const gridTop = 132
  const legendTop = gridTop + gridHeight + 32

  context.font = bodyFont
  const heading = `${paletteName}　·　实际 ${actualColors} 色　·　共 ${countFormat.format(totalBeads)} 颗`
  const headingLines = wrapText(context, heading, innerWidth)
  const occupied = occupiedGridSize(pattern)
  if (occupied && (occupied.width < pattern.width || occupied.height < pattern.height)) {
    headingLines.push(...wrapText(context, `图案约 ${fullSizeCm(occupied.width, occupied.height, pitchMm)}`, innerWidth))
  }
  const columns = Math.max(1, Math.floor(innerWidth / 290))
  const gap = 28
  const columnWidth = (innerWidth - (columns - 1) * gap) / columns
  const rows = []
  for (let i = 0; i < materials.length; i += columns) {
    const entries = materials.slice(i, i + columns).map(material => {
      const quantity = countFormat.format(material.count) + ' 颗'
      const codeWidth = columnWidth - 42 - context.measureText(quantity).width
      return { material, quantity, lines: wrapText(context, material.code, codeWidth) }
    })
    rows.push({ entries, height: 20 + 24 * Math.max(...entries.map(entry => entry.lines.length)) })
  }
  const listTop = legendTop + 48 + 26 * headingLines.length
  canvas.width = sheetWidth
  canvas.height = listTop + (rows.length ? rows.reduce((h, row) => h + row.height, 0) : 36) + margin

  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.textBaseline = 'top'
  context.fillStyle = '#29283a'
  context.font = `700 30px ${canvasFont}`
  context.fillText('拼豆图纸', margin, 20)
  context.font = bodyFont
  context.fillStyle = '#585765'
  const size = fullSizeCm(pattern.width, pattern.height, pitchMm)
  context.fillText(`${pattern.width} × ${pattern.height} 格　·　估算格距 ${pitchMm} mm/格　·　满幅约 ${size}`, margin, 68)

  context.save()
  context.translate(gridLeft, gridTop)
  context.font = `14px ${canvasFont}`
  context.textAlign = 'center'
  context.textBaseline = 'bottom'
  for (let col = 1; col <= pattern.width; col++) {
    if (col === 1 || col % 5 === 0 || col === pattern.width) {
      context.fillText(String(col), (col - 0.5) * cellSize, -5)
    }
  }
  context.textAlign = 'right'
  context.textBaseline = 'middle'
  for (let row = 1; row <= pattern.height; row++) {
    if (row === 1 || row % 5 === 0 || row === pattern.height) {
      context.fillText(String(row), -7, (row - 0.5) * cellSize)
    }
  }
  paintGrid(context, pattern, true, majorGridLines)
  context.restore()

  context.fillStyle = '#29283a'
  context.font = `700 24px ${canvasFont}`
  context.fillText('备料清单', margin, legendTop)
  context.font = bodyFont
  context.fillStyle = '#585765'
  headingLines.forEach((line, i) => context.fillText(line, margin, legendTop + 36 + i * 26))
  let y = listTop
  if (!rows.length) context.fillText('暂无用豆', margin, y + 5)
  for (const row of rows) {
    row.entries.forEach(({ material, quantity, lines }, col) => {
      const left = margin + col * (columnWidth + gap)
      context.fillStyle = '#dddce4'
      context.fillRect(left, y, columnWidth, 1)
      context.fillStyle = material.hex
      context.fillRect(left + 0.5, y + 12.5, 20, 20)
      context.strokeStyle = '#0004'
      context.strokeRect(left + 0.5, y + 12.5, 20, 20)
      context.fillStyle = '#29283a'
      context.textAlign = 'left'
      lines.forEach((line, i) => context.fillText(line, left + 30, y + 10 + i * 24))
      context.textAlign = 'right'
      context.fillText(quantity, left + columnWidth, y + 10)
    })
    y += row.height
  }
}

export async function exportPatternPng(pattern: Pattern, sourceName: string, pitchMm = defaultPitchMm, majorGridLines = false) {
  const canvas = document.createElement('canvas')
  try {
    // The same variable face supplies all weights used by the sheet.
    await document.fonts.load(`18px ${canvasFont}`, '拼豆图纸')
    drawSheet(canvas, pattern, pitchMm, majorGridLines)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
      if (result) resolve(result)
      else reject(new Error('PNG 编码失败，请重试导出。'))
    }, 'image/png'))
    const stem = sourceName.replace(/\.[^.]+$/, '') || '拼豆'
    saveFile(blob, `${stem}-${pattern.width}x${pattern.height}-拼豆图纸.png`)
  } finally {
    canvas.width = canvas.height = 0
  }
}
