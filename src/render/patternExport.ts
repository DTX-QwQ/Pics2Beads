import type { countMaterials, Pattern } from '../models/pattern'
import { fullSizeCm, occupiedGridSize } from '../models/dimensions'
import { patternPng } from './patternPng'

/** Capture the committed revision and its existing material tally before any async work. */
export interface ExportSheet {
  pattern: Pattern
  usage: ReturnType<typeof countMaterials>
  pitchMm: number
  majorGridLines: boolean
}

function csvField(value: string) {
  return '"' + value.replaceAll('"', '""') + '"'
}

export function materialsCsv({ paletteName, materials }: ExportSheet['usage']) {
  const rows = materials.map(({ code, count }) => [csvField(paletteName), csvField(code), count].join(','))
  return new Blob(['\uFEFF', ['色卡名称,色号,颗数', ...rows, ''].join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

export function prepareChart(sheet: ExportSheet) {
  const { pattern, usage, pitchMm } = sheet
  const { width, height } = pattern
  const occupied = occupiedGridSize(pattern)
  const size = fullSizeCm(width, height, pitchMm)
  return {
    ...sheet,
    dimensions: `${width} × ${height} 格　·　估算格距 ${pitchMm} mm/格　·　满幅约 ${size}`,
    totals: `实际 ${usage.actualColors} 色　·　共 ${usage.totalBeads.toLocaleString('zh-CN')} 颗`,
    motif: occupied && (occupied.width < width || occupied.height < height)
      ? '图案约 ' + fullSizeCm(occupied.width, occupied.height, pitchMm) : '',
  }
}

export type Chart = ReturnType<typeof prepareChart>

export async function exportFile(format: 'png' | 'pdf' | 'csv', sheet: ExportSheet, sourceName = '') {
  const stem = sourceName.replace(/\.[^.]+$/, '') || '拼豆'
  const name = `${stem}-${sheet.pattern.width}x${sheet.pattern.height}`
  if (format === 'csv') return { name: name + '-备料清单.csv', blob: materialsCsv(sheet.usage) }

  const chart = prepareChart(sheet)
  const render = format === 'png' ? patternPng : (await import('./patternPdf')).patternPdf
  return { name: name + '-拼豆图纸.' + format, blob: await render(chart) }
}
