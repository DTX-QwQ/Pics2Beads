import type { Grid } from './dimensions'
import type { Pattern } from './pattern'

export interface Point { x: number; y: number }
export interface GridView { left: number; top: number; cell: number }

export function fitGrid(grid: Grid, viewport: Grid): GridView {
  const cell = Math.min(64, Math.max(1, viewport.width - 24) / grid.width, Math.max(1, viewport.height - 24) / grid.height)
  return { cell, left: (viewport.width - grid.width * cell) / 2, top: (viewport.height - grid.height * cell) / 2 }
}

export function gridPoint(view: GridView, point: Point): Point {
  return { x: (point.x - view.left) / view.cell, y: (point.y - view.top) / view.cell }
}

export function cellAt(point: Point, grid: Grid): Point | null {
  return point.x >= 0 && point.x < grid.width && point.y >= 0 && point.y < grid.height
    ? { x: Math.floor(point.x), y: Math.floor(point.y) } : null
}

/** A regular click selects a palette index. Keep all of its islands on the first Ctrl click. */
export function toggleColorRegion({ width, matrix }: Pattern, start: number, selected: ReadonlySet<number> | number): ReadonlySet<number> {
  const color = matrix[start]
  if (!color && typeof selected !== 'number') return selected
  const next = typeof selected === 'number' ? new Set<number>() : new Set(selected)
  if (typeof selected === 'number' && selected > 0) {
    matrix.forEach((index, position) => { if (index === selected) next.add(position) })
  }
  if (!color) return next
  const remove = next.has(start)
  const stack: number[] = []
  // Selections always contain whole regions, so the new membership doubles as a visited flag.
  function visit(position: number) {
    if (matrix[position] !== color || next.has(position) !== remove) return
    if (remove) next.delete(position)
    else next.add(position)
    stack.push(position)
  }
  visit(start)
  while (stack.length) {
    const position = stack.pop()!
    const x = position % width
    if (x > 0) visit(position - 1)
    if (x < width - 1) visit(position + 1)
    if (position >= width) visit(position - width)
    if (position + width < matrix.length) visit(position + width)
  }
  return next
}

/** Rasterize the closed lasso at cell centers, using the even-odd rule for crossed loops. */
export function lassoCells(points: readonly Point[], grid: Grid): Set<number> {
  const positions = new Set<number>()
  if (points.length < 3) return positions
  const crossings = new Map<number, number[]>()
  let previous = points[points.length - 1]
  for (const point of points) {
    const [low, high] = previous.y < point.y ? [previous, point] : [point, previous]
    previous = point
    // Half-open spans count a shared vertex once and skip horizontal edges.
    const end = Math.min(grid.height, Math.ceil(high.y - 0.5))
    for (let y = Math.max(0, Math.ceil(low.y - 0.5)); y < end; y++) {
      const x = low.x + (y + 0.5 - low.y) * (high.x - low.x) / (high.y - low.y)
      const row = crossings.get(y)
      if (row) row.push(x)
      else crossings.set(y, [x])
    }
  }
  for (const [y, row] of crossings) {
    row.sort((a, b) => a - b)
    for (let i = 0; i + 1 < row.length; i += 2) {
      const end = Math.min(grid.width, Math.ceil(row[i + 1] - 0.5))
      for (let x = Math.max(0, Math.ceil(row[i] - 0.5)); x < end; x++) positions.add(y * grid.width + x)
    }
  }
  return positions
}

/** Keep the hand-drawn path permanent. Only the interior uses the implicit closing edge. */
export class LassoSelection {
  private readonly grid: Grid
  private readonly points: Point[] = []
  private readonly trail = new Set<number>()
  private cached?: Set<number>

  constructor(grid: Grid, start: Point) {
    this.grid = grid
    this.add(start)
  }

  add(point: Point) {
    const last = this.points.at(-1)
    if (last && last.x === point.x && last.y === point.y) return
    traceCells(last ?? point, point, this.grid, this.trail)
    this.points.push(point)
    this.cached = undefined
  }

  get cells() {
    if (!this.cached) {
      this.cached = lassoCells(this.points, this.grid)
      for (const index of this.trail) this.cached.add(index)
    }
    return this.cached
  }
}

/** Keep the grid point under the wheel or between the fingers attached to its screen anchor. */
export function anchoredView(view: GridView, from: Point, to: Point, cell: number): GridView {
  const anchor = gridPoint(view, from)
  return { cell, left: to.x - anchor.x * cell, top: to.y - anchor.y * cell }
}

/** Clip the pointer segment before walking grid crossings, including sparse drag events. */
export function traceCells(from: Point, to: Point, grid: Grid, positions: Set<number>) {
  const dx = to.x - from.x, dy = to.y - from.y
  let enter = 0, leave = 1
  for (const [start, delta, size] of [[from.x, dx, grid.width], [from.y, dy, grid.height]]) {
    if (delta === 0) {
      if (start < 0 || start >= size) return
      continue
    }
    const a = -start / delta, b = (size - start) / delta
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
  }
  if (enter > leave) return
  if (enter === leave && !cellAt({ x: from.x + dx * enter, y: from.y + dy * enter }, grid)) return

  const axisCell = (value: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(value)))
  let x = axisCell(from.x + dx * enter, grid.width), y = axisCell(from.y + dy * enter, grid.height)
  const endX = axisCell(from.x + dx * leave, grid.width), endY = axisCell(from.y + dy * leave, grid.height)
  const stepX = Math.sign(dx), stepY = Math.sign(dy)
  positions.add(y * grid.width + x)
  while (x !== endX || y !== endY) {
    const crossX = x === endX ? Infinity : (x + (dx > 0 ? 1 : 0) - from.x) / dx
    const crossY = y === endY ? Infinity : (y + (dy > 0 ? 1 : 0) - from.y) / dy
    if (crossX <= crossY) x += stepX
    if (crossY <= crossX) y += stepY
    positions.add(y * grid.width + x)
  }
}
