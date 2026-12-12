<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { SourceImage } from '../platform/browser'
import type { CropRegion } from '../workers/messages'
import WorkbenchIcon from './WorkbenchIcon.vue'

const props = defineProps<{ source: SourceImage; crop: CropRegion }>()
const stage = ref<HTMLElement>()
const viewport = ref({ width: 0, height: 0 })
const manualScale = ref<number>()
const offset = ref({ x: 0, y: 0 })
const cropped = computed(() => props.crop.width !== props.source.width || props.crop.height !== props.source.height)
const fitScale = computed(() => {
  const { width, height } = viewport.value
  const gutter = Math.min(40, Math.min(width, height) * 0.12)
  return Math.min(Math.max(1, width - gutter) / props.crop.width, Math.max(1, height - gutter) / props.crop.height)
})
const scale = computed(() => manualScale.value ?? fitScale.value)
const minScale = computed(() => Math.min(0.1, fitScale.value))
const maxScale = computed(() => Math.max(8, fitScale.value * 4))
const width = computed(() => props.crop.width * scale.value)
const height = computed(() => props.crop.height * scale.value)
const canPan = computed(() => width.value > viewport.value.width || height.value > viewport.value.height)
let drag: { pointer: number; x: number; y: number } | undefined

function pan(x: number, y: number) {
  const dx = Math.max(0, (width.value - viewport.value.width) / 2)
  const dy = Math.max(0, (height.value - viewport.value.height) / 2)
  offset.value = { x: Math.max(-dx, Math.min(dx, x)), y: Math.max(-dy, Math.min(dy, y)) }
}

function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !canPan.value) return
  stage.value?.setPointerCapture(event.pointerId)
  drag = { pointer: event.pointerId, x: event.clientX - offset.value.x, y: event.clientY - offset.value.y }
}

function move(event: PointerEvent) {
  if (drag?.pointer === event.pointerId) pan(event.clientX - drag.x, event.clientY - drag.y)
}

function zoom(value?: number) {
  const previous = scale.value
  manualScale.value = value === undefined ? undefined : Math.min(maxScale.value, Math.max(minScale.value, value))
  const factor = scale.value / previous
  pan(offset.value.x * factor, offset.value.y * factor)
}

const observer = new ResizeObserver(([{ contentRect }]) => {
  viewport.value = { width: contentRect.width, height: contentRect.height }
  pan(offset.value.x, offset.value.y)
})
onMounted(() => observer.observe(stage.value!))
onUnmounted(() => observer.disconnect())
watch(() => props.crop, () => zoom())
</script>

<template>
  <div ref="stage" class="image-viewport" :class="{ pannable: canPan }"
    @pointerdown="start" @pointermove="move" @lostpointercapture="drag = undefined">
    <div class="image-frame" :style="{
      width: width + 'px', height: height + 'px',
      left: (viewport.width - width) / 2 + offset.x + 'px', top: (viewport.height - height) / 2 + offset.y + 'px',
    }">
      <img class="original" :class="{ magnified: scale >= 3 }" :src="source.previewUrl" :alt="source.file.name + ' 的原图预览'" draggable="false"
        :style="{ width: source.width * scale + 'px', height: source.height * scale + 'px',
          left: -crop.x * scale + 'px', top: -crop.y * scale + 'px' }" />
    </div>
  </div>
  <footer class="canvas-footer">
    <span class="canvas-status">原图 {{ source.width }} × {{ source.height }} px
      <span v-if="cropped">已裁剪</span>
    </span>
    <div class="view-controls">
      <slot />
      <div class="zoom-controls" role="group" aria-label="原图缩放">
        <button class="icon-button" type="button" aria-label="缩小" title="缩小" :disabled="scale <= minScale" @click="zoom(scale / 1.25)">
          <WorkbenchIcon name="minus" :size="16" />
        </button>
        <button class="view-button zoom-value" type="button" title="原始尺寸 (100%)" aria-label="原始尺寸" @click="zoom(1)">
          {{ Number((scale * 100).toFixed(scale < 0.1 ? 1 : 0)) }}%
        </button>
        <button class="icon-button" type="button" aria-label="放大" title="放大" :disabled="scale >= maxScale" @click="zoom(scale * 1.25)">
          <WorkbenchIcon name="plus" :size="16" />
        </button>
      </div>
      <button class="view-button fit-button" type="button" aria-label="适应画布" title="适应画布" @click="zoom()">
        <WorkbenchIcon name="frame" :size="16" /><span>适应画布</span>
      </button>
    </div>
  </footer>
</template>

<style scoped>
.image-viewport {
  position: relative; flex: 1; min-height: 0; overflow: hidden; user-select: none;
  background: var(--dots) center / 16px 16px #f7f8fb;
}
.pannable { touch-action: none; cursor: grab; }
.pannable:active { cursor: grabbing; }
.image-frame {
  position: absolute; overflow: hidden; pointer-events: none;
  box-shadow: 0 0 0 1px #22213312, 0 3px 14px #24213510;
  background: repeating-conic-gradient(#e4e3e9 0 25%, white 0 50%) 0 0 / 16px 16px;
}
.original { display: block; position: absolute; }
.magnified { image-rendering: pixelated; }
.canvas-status { font-variant-numeric: tabular-nums; }
.canvas-status span { margin-left: 5px; color: var(--accent); }
.zoom-value { min-width: 52px; color: var(--ink); }
.fit-button { padding-left: 14px; }
@media (max-width: 480px), (max-width: 800px) and (max-height: 480px) {
  .fit-button { padding-left: 9px; margin-left: 0; }
  .fit-button span { display: none; }
  .zoom-value { min-width: 40px; padding-inline: 2px; }
  .canvas-status span { display: none; }
}
@media (max-height: 480px) and (max-width: 800px) {
  .zoom-controls .icon-button, .fit-button { min-width: 28px; width: 28px; margin-left: 0; padding: 0; }
}
</style>
