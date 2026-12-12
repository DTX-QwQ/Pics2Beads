import { jsPDF } from 'jspdf'
import { canvasFont, labelColor } from './patternCanvas'
import type { Chart } from './patternExport'

const margin = 26
const gridTop = 78
const ink = '#29283a'
const secondary = '#585765'
const numbers = new Intl.NumberFormat('zh-CN')

function registerFont(pdf: jsPDF, bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  pdf.addFileToVFS('chart-sc.ttf', btoa(binary))
  pdf.addFont('chart-sc.ttf', 'Bead', 'normal')
  pdf.setFont('Bead')
  if (!pdf.getFont().metadata.characterToGlyph?.('豆'.codePointAt(0))) {
    throw new Error('PDF 中文字体无法使用，请重新加载页面。')
  }
}

// The bundled subset covers the sheet, built-in codes and common test cards.
// Capture other user-defined glyphs once, with the same fallback face as the PNG.
function makeLabel(pdf: jsPDF, value: string, color: string) {
  const text = value.replace(/[\r\n\t]+/g, ' ')
  const font = pdf.getFont().metadata
  let image: string | undefined
  let ratio = pdf.setFontSize(10).getTextWidth(text) / 10
  if (Array.from(text).some(char => !font.characterToGlyph(char.codePointAt(0)))) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法绘制自定义色号，请检查浏览器是否支持 Canvas。')
    ctx.font = `550 48px ${canvasFont}`
    canvas.width = Math.min(8192, Math.ceil(ctx.measureText(text).width) + 4)
    canvas.height = 72
    ctx.font = `550 48px ${canvasFont}`
    ctx.fillStyle = color
    ctx.fillText(text, 2, 54, canvas.width - 4)
    ratio = canvas.width / 48
    image = canvas.toDataURL()
  }
  return (left: number, centerY: number, size: number, maxWidth: number, centered = false) => {
    const height = Math.min(size, maxWidth / ratio)
    const width = height * ratio
    const x = centered ? left + (maxWidth - width) / 2 : left
    if (image) pdf.addImage(image, 'PNG', x, centerY - height * .75, width, height * 1.5)
    else pdf.setFontSize(height).setTextColor(color).text(text, x, centerY + height * .36)
  }
}

interface Region {
  x: number; y: number; width: number; height: number
}

/** Detail pages keep global row/column numbers and never repeat a boundary cell. */
export function detailRegions(width: number, height: number, landscape: boolean): Region[] {
  const columns = Math.ceil(width / (landscape ? 52 : 39))
  const rows = Math.ceil(height / (landscape ? 39 : 52))
  const tileWidth = Math.ceil(width / columns)
  const tileHeight = Math.ceil(height / rows)
  const regions: Region[] = []
  for (let y = 0; y < height; y += tileHeight) {
    for (let x = 0; x < width; x += tileWidth) {
      regions.push({ x, y, width: Math.min(tileWidth, width - x), height: Math.min(tileHeight, height - y) })
    }
  }
  return regions
}

function drawGrid(pdf: jsPDF, chart: Chart, labels: Map<number, ReturnType<typeof makeLabel>>,
  region: Region, cell: number) {
  const { pattern, majorGridLines } = chart
  const { width, height } = region
  const w = width * cell, h = height * cell
  const left = (pdf.internal.pageSize.getWidth() + 20 - w) / 2
  for (let row = 0; row < height; row++) {
    const y = gridTop + row * cell
    for (let col = 0; col < width; col++) {
      const x = left + col * cell
      const index = pattern.matrix[(region.y + row) * pattern.width + region.x + col]
      if (!index) {
        pdf.setFillColor('#b8bac3').circle(x + cell / 2, y + cell / 2, cell * .052, 'F')
        continue
      }
      pdf.setFillColor(pattern.palette.colors[index - 1].hex).rect(x, y, cell, cell, 'F')
      labels.get(index)!(x + cell * .07, y + cell / 2, cell * .58, cell * .86, true)
    }
  }

  // Contrast both edges against dark and light beads, including the five-cell guides.
  for (const vertical of [true, false]) {
    const start = vertical ? region.x : region.y
    const count = vertical ? width : height
    for (let i = 0; i <= count; i++) {
      const x = left + (vertical ? i * cell : 0)
      const y = gridTop + (vertical ? 0 : i * cell)
      const major = majorGridLines && (start + i) % 5 === 0 && i > 0 && i < count
      const weight = Math.min(cell / 10, major ? .86 : .25)
      const endX = vertical ? x : x + w, endY = vertical ? y + h : y
      pdf.setDrawColor('#ffffff').setLineWidth(weight * 1.8).line(x, y, endX, endY)
      pdf.setDrawColor(major ? '#393b48' : '#868491').setLineWidth(weight).line(x, y, endX, endY)
      const number = start + i + 1
      if (i === count || (i !== 0 && i !== count - 1 && number % 5)) continue
      const size = Math.min(8, cell * .85, vertical ? cell * 1.5 / String(number).length : 8)
      pdf.setTextColor(secondary).setFontSize(size)
      if (vertical) pdf.text(String(number), x + cell / 2, y - 5, { align: 'center' })
      else pdf.text(String(number), x - 5, y + cell / 2 + size * .36, { align: 'right' })
    }
  }
  return gridTop + h
}

export async function patternPdf(chart: Chart) {
  const [response] = await Promise.all([
    fetch(import.meta.env.BASE_URL + 'fonts/chart-sc.ttf'),
    document.fonts.load(`550 18px ${canvasFont}`, '拼豆图纸'),
  ])
  if (!response.ok) throw new Error('无法加载 PDF 中文字体，请刷新后重试。')
  return renderPdf(chart, new Uint8Array(await response.arrayBuffer()))
}

export function renderPdf(chart: Chart, fontBytes: Uint8Array) {
  const { pattern, usage, dimensions, totals, motif } = chart
  const { width, height } = pattern
  const landscape = width > height * 1.17
  const orientation = landscape ? 'landscape' : 'portrait'
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation, compress: true, precision: 6, putOnlyUsedFonts: true })
  registerFont(pdf, fontBytes)
  pdf.setProperties({ title: '拼豆图纸', creator: '拼豆工坊' })
  const pageWidth = pdf.internal.pageSize.getWidth(), pageHeight = pdf.internal.pageSize.getHeight()
  const innerWidth = pageWidth - 2 * margin
  const palette = makeLabel(pdf, usage.paletteName, secondary)
  const labels = new Map(usage.materials.map(m => [m.index, makeLabel(pdf, m.code, labelColor(m.hex))]))

  function header(title: string, range = '') {
    pdf.setTextColor(ink).setFontSize(16).text(title, margin, 34)
    const size = Math.min(10, (innerWidth - 140) / pdf.setFontSize(10).getTextWidth(dimensions) * 10)
    pdf.setFontSize(size).text(dimensions, margin + 84, 33)
    const summary = motif ? totals + '　·　' + motif : totals
    pdf.setTextColor(secondary).setFontSize(10)
    const available = innerWidth - pdf.getTextWidth(summary) - pdf.getTextWidth(range) - 30
    palette(margin, 49, 10, available)
    pdf.setFontSize(10).setTextColor(secondary).text(summary, pageWidth - margin, 53, { align: 'right' })
    if (range) pdf.setTextColor('#5341a7').text(range, margin + available + 15, 53)
  }

  header('拼豆图纸')
  const gridWidth = innerWidth - 22
  // Keep the legend heading and at least one full row on the overview page.
  const legendSpace = 26 + 20 + 10 + margin + 2
  const cell = Math.min(28, gridWidth / width, (pageHeight - gridTop - legendSpace) / height)
  const bottom = drawGrid(pdf, chart, labels, { x: 0, y: 0, width, height }, cell)
  const columns = Math.floor(innerWidth / 165)
  const stride = (innerWidth + 18) / columns
  let y = bottom + 26
  pdf.setFontSize(12).setTextColor(ink).text('备料清单', margin, y)
  if (!usage.materials.length) pdf.setFontSize(10).setTextColor(secondary).text('暂无用豆', margin + 68, y)
  y += 20
  usage.materials.forEach((item, i) => {
    const col = i % columns
    if (col === 0 && y + 10 > pageHeight - margin) {
      pdf.addPage('a4', orientation)
      header('备料清单')
      y = 80
    }
    const x = margin + col * stride, right = x + stride - 18
    const quantity = numbers.format(item.count) + ' 颗'
    pdf.setDrawColor('#dfdfe8').setLineWidth(.5).line(x, y - 11, right, y - 11)
    pdf.setFillColor(item.hex).setDrawColor('#aaa9b4').rect(x, y - 5, 10, 10, 'FD')
    pdf.setFontSize(10).setTextColor(ink).text(quantity, right, y + 3.6, { align: 'right' })
    makeLabel(pdf, item.code, ink)(x + 16, y, 10, right - x - 22 - pdf.getTextWidth(quantity))
    if (col === columns - 1) y += 22
  })

  if (cell < 10.5) {
    const regions = detailRegions(width, height, landscape)
    const scale = Math.min(gridWidth / regions[0].width, (pageHeight - gridTop - margin) / regions[0].height)
    for (const region of regions) {
      const { x, y, width: w, height: h } = region
      pdf.addPage('a4', orientation)
      header('分区图纸', `第 ${x + 1}–${x + w} 列　·　第 ${y + 1}–${y + h} 行`)
      drawGrid(pdf, chart, labels, region, scale)
    }
  }
  const pages = pdf.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i).setTextColor(secondary).setFontSize(9).text(`${i} / ${pages}`, pageWidth - margin, 33, { align: 'right' })
  }
  return pdf.output('blob')
}
