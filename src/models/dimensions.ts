import type { Pattern } from './pattern'

export type Grid = { width: number; height: number }
export type SizeAnchor = keyof Grid | 'longEdge'
export const defaultPitchMm = 2.6

export function scaledGrid(crop: Grid, anchor: SizeAnchor, size: number): Grid {
  const axis = anchor === 'longEdge' ? (crop.width >= crop.height ? 'width' : 'height') : anchor
  return axis === 'width'
    ? { width: size, height: Math.max(1, Math.round(size * crop.height / crop.width)) }
    : { width: Math.max(1, Math.round(size * crop.width / crop.height)), height: size }
}

/** A wasm32 Vec<u32> must fit in one allocation, limited to isize::MAX bytes. */
export function fitsMatrix(grid: Grid): boolean {
  return grid.width * grid.height * Uint32Array.BYTES_PER_ELEMENT <= 0x7fff_ffff
}

export function cmToCells(cm: number, pitchMm: number): number | null {
  if (!Number.isFinite(cm) || cm <= 0 || !Number.isFinite(pitchMm) || pitchMm <= 0) return null
  const cells = Math.max(1, Math.round(cm * 10 / pitchMm))
  return Number.isSafeInteger(cells) ? cells : null
}

export function cellsToCm(cells: number, pitchMm: number): number {
  return Number((cells * pitchMm / 10).toFixed(2))
}

export function fullSizeCm(width: number, height: number, pitchMm = defaultPitchMm): string {
  return `${cellsToCm(width, pitchMm)} × ${cellsToCm(height, pitchMm)} cm`
}

/** Inclusive nonempty bounds, including any gaps between beads. */
export function occupiedGridSize(pattern: Pattern): Grid | null {
  let left = pattern.width, right = -1, top = pattern.height, bottom = -1
  for (let i = 0; i < pattern.matrix.length; i++) {
    if (pattern.matrix[i] === 0) continue
    const x = i % pattern.width
    const y = Math.floor(i / pattern.width)
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(y, top)
    bottom = y
  }
  return right < 0 ? null : { width: right - left + 1, height: bottom - top + 1 }
}
