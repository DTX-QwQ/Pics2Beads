<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { EditorTool } from '../models/editing'
import { anchoredView, cellAt, fitGrid, gridPoint, LassoSelection, toggleColorRegion, traceCells, type GridView, type Point } from '../models/gridViewport'
import type { Pattern } from '../models/pattern'
import { cellSize, paintGrid, paintOriginal } from '../render/patternCanvas'
import { useWorkspaceStore } from '../stores/workspace'
import ColorLimitDialog from './ColorLimitDialog.vue'
import EditorToolbar from './EditorToolbar.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const props = defineProps<{ pattern: Pattern; majorGridLines: boolean }>()
const viewOriginal = defineModel<boolean>('viewOriginal', { required: true })
const emit = defineEmits<{ inspectMaterial: [index: number] }>()
const workspace = useWorkspaceStore()
const original = computed(() => viewOriginal.value ? workspace.patternOriginal : null)
const activeTool = computed(() => viewOriginal.value ? 'pan' : workspace.tool)
const canvas = ref<HTMLCanvasElement>()
const viewport = shallowRef({ width: 0, height: 0 })
const view = shallowRef<GridView>({ left: 0, top: 0, cell: cellSize })
const cursor = shallowRef<Point | null>(null)
const regionCells = shallowRef<ReadonlySet<number>>(new Set())
const lassoCount = ref<number | null>(null)
const error = ref('')
const minCell = computed(() => Math.min(4, fitGrid(props.pattern, viewport.value).cell))
const maxCell = 128
const pointerPositions = new Map<number, Point>()
type Lasso = { kind: 'lasso'; selection: LassoSelection; base: Pattern; color: number }
type Gesture =
  | { kind: 'stroke'; last: Point; base: Pattern; color: number; positions: Set<number> }
  | Lasso
  | { kind: 'pick'; region: boolean }
  | { kind: 'pan'; start: Point; view: GridView }
  | { kind: 'pinch'; start: Point; distance: number; view: GridView }
let gesture: Gesture | null = null
let fitting = true
let observer: ResizeObserver
let frame = 0
let mounted = false

const originalInfo = computed(() => {
  if (!original.value) return
  const { image, crop } = original.value
  const cropped = crop.width !== image.naturalWidth || crop.height !== image.naturalHeight
  return (cropped ? '已裁剪 · ' : '') + `原图 ${image.naturalWidth} × ${image.naturalHeight} px`
})
const readout = computed(() => {
  if (lassoCount.value !== null) {
    if (!lassoCount.value) return '拖入图纸开始圈选'
    return `已圈选 ${lassoCount.value} 格 · 松手${workspace.tool === 'eraser' ? '擦除' : '填充'}`
  }
  const point = cursor.value
  if (!point) return ''
  const index = props.pattern.matrix[point.y * props.pattern.width + point.x]
  return `第 ${point.x + 1} 列 · 第 ${point.y + 1} 行 · ${index ? props.pattern.palette.colors[index - 1].code : '空格'}`
})
const lassoMode = computed(() => workspace.strokeMode === 'lasso' && (workspace.tool === 'brush' || workspace.tool === 'eraser'))
const toolHint = computed(() => {
  if (lassoMode.value) return workspace.tool === 'eraser' ? '圈出范围，松手擦除' : '圈出范围，松手填充'
  if (workspace.tool === 'pointer') {
    if (regionCells.value.size) return 'Ctrl + 单击增减色块 · Esc 清空'
    return workspace.selectedMaterialIndex ? '再点同色取消' : '单击选同色 · Ctrl + 单击多选色块'
  }
  return ''
})
const touchHint = computed(() => lassoMode.value ? toolHint.value : ({
  pointer: workspace.selectedMaterialIndex ? '再点同色取消' : '点选高亮',
  brush: '单指绘制', eraser: '单指擦除', picker: '轻点取色', pan: '单指平移',
})[workspace.tool])

function fit() {
  fitting = true
  view.value = fitGrid(props.pattern, viewport.value)
}

function moveView(next: GridView) {
  fitting = false
  const { width, height } = viewport.value
  const w = next.cell * props.pattern.width, h = next.cell * props.pattern.height
  const mx = Math.min(24, w, width / 2), my = Math.min(24, h, height / 2)
  view.value = { cell: next.cell,
    left: Math.min(width - mx, Math.max(mx - w, next.left)),
    top: Math.min(height - my, Math.max(my - h, next.top)) }
}

function zoom(cell: number, at = { x: viewport.value.width / 2, y: viewport.value.height / 2 }) {
  moveView(anchoredView(view.value, at, at, Math.min(maxCell, Math.max(minCell.value, cell))))
}

function selectTool(tool: EditorTool) {
  if (viewOriginal.value && tool === 'pan') return
  viewOriginal.value = false
  workspace.tool = tool
}

function showCodes() {
  viewOriginal.value = false
  zoom(Math.max(cellSize, view.value.cell))
}
defineExpose({ showCodes })

function measure() {
  if (!canvas.value) return
  const { width, height } = canvas.value.getBoundingClientRect()
  const previous = viewport.value
  viewport.value = { width, height }
  if (fitting) fit()
  else moveView({ ...view.value, left: view.value.left + (width - previous.width) / 2, top: view.value.top + (height - previous.height) / 2 })
  scheduleDraw()
}

function scheduleDraw() {
  if (mounted && !frame) frame = requestAnimationFrame(draw)
}

function drawLasso(ctx: CanvasRenderingContext2D, lasso: Lasso, cell: number) {
  const cells = lasso.selection.cells
  lassoCount.value = cells.size
  const rim = Math.min(2, cell * 0.1)
  ctx.save()
  const tint = lasso.color === 0 ? '#ed4054' : '#318bd6'
  ctx.fillStyle = tint + (cell >= 24 ? '50' : 'a6')
  ctx.lineWidth = rim
  ctx.strokeStyle = '#ffffffcc'
  for (const position of cells) {
    const x = (position % lasso.base.width) * cell, y = Math.floor(position / lasso.base.width) * cell
    ctx.fillRect(x, y, cell, cell)
    if (cell >= 3) ctx.strokeRect(x + rim, y + rim, cell - 2 * rim, cell - 2 * rim)
  }
  ctx.restore()
}

function draw() {
  frame = 0
  const el = canvas.value
  const { width, height } = viewport.value
  if (!el || !width || !height) return
  const dpr = window.devicePixelRatio || 1
  if (el.width !== Math.round(width * dpr)) el.width = Math.round(width * dpr)
  if (el.height !== Math.round(height * dpr)) el.height = Math.round(height * dpr)
  const ctx = el.getContext('2d')
  if (!ctx) { error.value = '无法绘制图纸，请检查浏览器是否支持 Canvas。'; return }
  const { left, top, cell } = view.value
  ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.translate(left, top)
  if (original.value) {
    paintOriginal(ctx, props.pattern, cell, original.value)
    return
  }
  ctx.save()
  ctx.scale(cell / cellSize, cell / cellSize)
  const highlight = workspace.highlightIndex ? { index: workspace.highlightIndex, cellPixels: cell }
    : regionCells.value.size ? { positions: regionCells.value, cellPixels: cell } : undefined
  paintGrid(ctx, props.pattern, cell >= 24, props.majorGridLines, {
    x0: Math.max(0, Math.floor(-left / cell)), y0: Math.max(0, Math.floor(-top / cell)),
    x1: Math.min(props.pattern.width, Math.ceil((width - left) / cell)),
    y1: Math.min(props.pattern.height, Math.ceil((height - top) / cell)),
  }, gesture?.kind === 'stroke' ? gesture : undefined,
  gesture?.kind === 'lasso' ? undefined : highlight)
  ctx.restore()
  if (gesture?.kind === 'lasso') {
    drawLasso(ctx, gesture, cell)
  } else if (cursor.value && cell >= 5 && workspace.tool !== 'pan') {
    const x = cursor.value.x * cell, y = cursor.value.y * cell
    ctx.lineWidth = 2
    ctx.strokeStyle = '#fff'
    ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2)
    ctx.lineWidth = 1
    ctx.strokeStyle = '#103f69'
    ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3)
  }
}

function localPoint(event: MouseEvent): Point {
  const rect = canvas.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function clearRegions() {
  if (regionCells.value.size) regionCells.value = new Set()
}

function pick(point: Point, region = false) {
  const position = point.y * props.pattern.width + point.x
  const index = props.pattern.matrix[position]
  if (workspace.tool === 'pointer') {
    if (region) {
      if (!index) return
      // Transfer the whole-color highlight before clearing the list's whole-sheet actions.
      regionCells.value = toggleColorRegion(props.pattern, position, workspace.selectedMaterialIndex ?? regionCells.value)
      workspace.selectedMaterialIndex = null
    } else {
      clearRegions()
      emit('inspectMaterial', index)
    }
  } else if (index) workspace.selectInk(index)
  else workspace.tool = 'eraser'
}

function fingerPair() {
  const [a, b] = pointerPositions.values()
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
}

function discardGesture() {
  const previous = gesture
  gesture = null
  lassoCount.value = null
  if (previous?.kind === 'stroke' || previous?.kind === 'lasso') workspace.cancelStroke(previous.base)
  scheduleDraw()
}

function startNavigation() {
  discardGesture()
  cursor.value = null
  if (pointerPositions.size >= 2) {
    const { center, distance } = fingerPair()
    gesture = { kind: 'pinch', start: center, distance, view: view.value }
  } else {
    const [start] = pointerPositions.values()
    gesture = { kind: 'pan', start, view: view.value }
  }
  scheduleDraw()
}

function down(event: PointerEvent) {
  if (event.button !== 0 && event.button !== 1) return
  event.preventDefault()
  const el = canvas.value!
  el.focus({ preventScroll: true })
  el.setPointerCapture(event.pointerId)
  const point = localPoint(event)
  pointerPositions.set(event.pointerId, point)
  if (pointerPositions.size > 1 || activeTool.value === 'pan' || event.button === 1) {
    startNavigation()
    return
  }
  const grid = gridPoint(view.value, point)
  cursor.value = cellAt(grid, props.pattern)
  if (!cursor.value && !lassoMode.value) return
  if (workspace.tool === 'picker' || workspace.tool === 'pointer') {
    gesture = { kind: 'pick', region: event.ctrlKey }
    return
  }
  const base = workspace.beginStroke()
  if (!base) return
  const color = workspace.tool === 'eraser' ? 0 : workspace.brushIndex
  if (lassoMode.value) gesture = { kind: 'lasso', base, color, selection: new LassoSelection(base, grid) }
  else {
    const positions = new Set<number>()
    traceCells(grid, grid, base, positions)
    gesture = { kind: 'stroke', base, positions, last: grid, color }
  }
  scheduleDraw()
}

function move(event: PointerEvent) {
  const point = localPoint(event)
  const grid = gridPoint(view.value, point)
  if (!pointerPositions.has(event.pointerId)) {
    if (!viewOriginal.value && !pointerPositions.size && event.pointerType !== 'touch') cursor.value = cellAt(grid, props.pattern)
    return
  }
  pointerPositions.set(event.pointerId, point)
  if (gesture?.kind === 'pinch') {
    const { center, distance } = fingerPair()
    const cell = Math.min(maxCell, Math.max(minCell.value, gesture.view.cell * distance / gesture.distance))
    moveView(anchoredView(gesture.view, gesture.start, center, cell))
  } else if (gesture?.kind === 'pan') {
    moveView(anchoredView(gesture.view, gesture.start, point, gesture.view.cell))
  } else {
    cursor.value = cellAt(grid, props.pattern)
    if (gesture?.kind === 'stroke' || gesture?.kind === 'lasso') {
      const samples = (event.getCoalescedEvents?.() ?? []).map(sample => gridPoint(view.value, localPoint(sample)))
      samples.push(grid)
      for (const next of samples) {
        if (gesture.kind === 'lasso') {
          gesture.selection.add(next)
        } else {
          traceCells(gesture.last, next, gesture.base, gesture.positions)
          gesture.last = next
        }
      }
      scheduleDraw()
    }
  }
}

function up(event: PointerEvent, cancelled = false) {
  if (!pointerPositions.has(event.pointerId)) return
  if (!cancelled) move(event)
  const finished = gesture
  gesture = null
  lassoCount.value = null
  pointerPositions.delete(event.pointerId)
  if (finished?.kind === 'stroke' || finished?.kind === 'lasso') {
    if (cancelled) workspace.cancelStroke(finished.base)
    else {
      // The final sample may arrive before the next preview frame.
      const cells = finished.kind === 'lasso' ? finished.selection.cells : finished.positions
      if (cells.size) workspace.finishStroke(finished.base, cells, finished.color)
      else workspace.cancelStroke(finished.base)
    }
  } else if (!cancelled && finished?.kind === 'pick' && cursor.value) pick(cursor.value, finished.region)
  if (pointerPositions.size) startNavigation()
  if (event.pointerType === 'touch') cursor.value = null
  scheduleDraw()
}

function wheel(event: WheelEvent) {
  if (pointerPositions.size) return
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.value.height : 1)
  const point = localPoint(event)
  zoom(view.value.cell * Math.exp(-pixels * 0.002), point)
  if (!viewOriginal.value) cursor.value = cellAt(gridPoint(view.value, point), props.pattern)
}

function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && gesture?.kind === 'lasso') {
    event.preventDefault()
    discardGesture()
    return
  }
  const target = event.target as HTMLElement | null
  if (event.defaultPrevented || event.isComposing || event.altKey || workspace.colorConflict || pointerPositions.size
    || target?.isContentEditable || target?.closest('input, select, textarea, dialog')) return
  const key = event.key.toLowerCase()
  if (key === 'escape' && regionCells.value.size) {
    event.preventDefault()
    clearRegions()
    return
  }
  if (event.ctrlKey && key === 'enter' && target === canvas.value && activeTool.value === 'pointer') {
    event.preventDefault()
    if (!event.repeat) pick(cursor.value ?? { x: 0, y: 0 }, true)
    return
  }
  if (event.ctrlKey || event.metaKey) {
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    const redo = key === 'y' || event.shiftKey
    if (redo ? !workspace.canRedo : !workspace.canUndo) return
    viewOriginal.value = false
    if (redo) workspace.redo()
    else workspace.undo()
    return
  }
  const keys: Record<string, EditorTool> = { v: 'pointer', b: 'brush', e: 'eraser', i: 'picker', h: 'pan' }
  if (keys[key]) { selectTool(keys[key]); return }
  if (target !== canvas.value) return
  if (key === '+' || key === '=' || key === '-') {
    event.preventDefault()
    zoom(view.value.cell * (key === '-' ? 1 / 1.5 : 1.5))
    return
  }
  const point = cursor.value ?? { x: 0, y: 0 }
  if (key === 'enter' || key === ' ') {
    event.preventDefault()
    if (viewOriginal.value) return
    cursor.value = point
    if (workspace.tool === 'picker' || workspace.tool === 'pointer') pick(point)
    else if (workspace.tool !== 'pan') {
      const base = workspace.beginStroke()
      if (base) workspace.finishStroke(base, new Set([point.y * base.width + point.x]), workspace.tool === 'eraser' ? 0 : workspace.brushIndex)
    }
    return
  }
  const arrows: Record<string, Point> = { arrowleft: { x: -1, y: 0 }, arrowright: { x: 1, y: 0 },
    arrowup: { x: 0, y: -1 }, arrowdown: { x: 0, y: 1 } }
  const delta = arrows[key]
  if (!delta) return
  event.preventDefault()
  if (viewOriginal.value) {
    const { left, top, cell } = view.value
    moveView({ cell, left: left - delta.x * cell, top: top - delta.y * cell })
    return
  }
  const next = cellAt({ x: point.x + delta.x, y: point.y + delta.y }, props.pattern)
  if (!next) return
  cursor.value = next
  const { cell, left, top } = view.value
  const x = left + next.x * cell, y = top + next.y * cell
  const shiftX = Math.max(0, -x) + Math.min(0, viewport.value.width - x - cell)
  const shiftY = Math.max(0, -y) + Math.min(0, viewport.value.height - y - cell)
  if (shiftX || shiftY) moveView({ cell, left: left + shiftX, top: top + shiftY })
}

watch(viewOriginal, () => {
  // A comparison is only a change of paint, never a new viewport or a brush stroke.
  pointerPositions.clear()
  cursor.value = null
  discardGesture()
}, { flush: 'sync' })
watch([() => props.pattern.width, () => props.pattern.height], () => {
  cursor.value = null
  fit()
  if (gesture?.kind === 'pinch' || gesture?.kind === 'pan') startNavigation()
})
watch(() => props.pattern, () => {
  clearRegions()
  if (gesture?.kind === 'stroke' || gesture?.kind === 'lasso' || gesture?.kind === 'pick') discardGesture()
  scheduleDraw()
}, { flush: 'sync' })
watch([() => workspace.tool, () => workspace.strokeMode], discardGesture, { flush: 'sync' })
watch([() => workspace.tool, () => workspace.selectedMaterialIndex], ([tool, index]) => {
  if (index || (tool !== 'pointer' && tool !== 'pan')) clearRegions()
})
watch([view, cursor, regionCells, () => props.majorGridLines, () => workspace.highlightIndex], scheduleDraw)
onMounted(() => {
  mounted = true
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(canvas.value!)
  window.addEventListener('keydown', keydown)
  void document.fonts.ready.then(scheduleDraw)
})
onUnmounted(() => {
  mounted = false
  discardGesture()
  cancelAnimationFrame(frame)
  observer.disconnect()
  window.removeEventListener('keydown', keydown)
})
</script>

<template>
  <EditorToolbar :active-tool="activeTool" @select-tool="selectTool" @edit="viewOriginal = false" />
  <div class="mat editor-mat">
    <div class="ruler-origin" aria-hidden="true"><i></i></div>
    <div class="ruler ruler-top" aria-hidden="true"></div><div class="ruler ruler-left" aria-hidden="true"></div>
    <div class="editor-viewport" :data-tool="activeTool">
      <canvas ref="canvas" class="editing-canvas" tabindex="0" role="group"
        :aria-label="viewOriginal ? '当前图纸的原图对照' : `${pattern.width} 列、${pattern.height} 行的拼豆图纸编辑画布`" aria-describedby="grid-keyboard"
        @focus="!viewOriginal && canvas?.matches(':focus-visible') && !cursor && (cursor = { x: 0, y: 0 })"
        @pointerdown="down" @pointermove="move" @pointerup="up($event)" @pointercancel="up($event, true)"
        @lostpointercapture="up($event, true)" @pointerleave="!pointerPositions.size && (cursor = null)" @wheel.prevent="wheel" />
    </div>
  </div>
  <div class="editor-navigation">
    <div class="editor-readouts">
      <span class="cell-readout" :title="originalInfo || readout || undefined">
        <template v-if="originalInfo">拖动平移<span class="original-info"> · {{ originalInfo }}</span></template>
        <template v-else-if="readout">{{ readout }}</template>
        <template v-else><span class="pointer-copy">{{ toolHint || '滚轮缩放' }}</span><span class="touch-copy">{{ touchHint }} · 双指缩放</span></template>
      </span>
      <output v-if="regionCells.size && !viewOriginal" class="edit-feedback" aria-label="选中格数" title="按 Esc 清空所选色块">已选 {{ regionCells.size.toLocaleString('zh-CN') }} 格</output>
      <output v-else class="edit-feedback" aria-label="本次用量变化" :title="workspace.editFeedback">{{ workspace.editFeedback }}</output>
    </div>
    <div class="zoom-controls" role="group" aria-label="画布缩放">
      <button class="icon-button" type="button" title="缩小" aria-label="缩小" :disabled="view.cell <= minCell" @click="zoom(view.cell / 1.5)"><WorkbenchIcon name="minus" :size="15" /></button>
      <span class="zoom-value">{{ Math.round(view.cell / cellSize * 100) }}%</span>
      <button class="icon-button" type="button" title="放大" aria-label="放大" :disabled="view.cell >= maxCell" @click="zoom(view.cell * 1.5)"><WorkbenchIcon name="plus" :size="15" /></button>
      <button class="icon-button fit-button" type="button" aria-label="适应画布" title="适应画布" @click="fit"><WorkbenchIcon name="frame" :size="16" /></button>
    </div>
  </div>
  <span id="grid-keyboard" class="sr-only">
    <template v-if="viewOriginal">方向键平移，加减键缩放。选择编辑工具可返回图纸。</template>
    <template v-else>方向键选格，回车在当前格应用工具。V 指针，B 画笔，E 橡皮，I 取色，H 平移。指针下按 Ctrl 加单击或回车可多选同色连通块。Esc 清空所选色块或取消圈选。</template>
  </span>
  <p v-if="error" class="error-note" role="alert">{{ error }}</p>
  <ColorLimitDialog v-if="workspace.colorConflict" />
</template>
