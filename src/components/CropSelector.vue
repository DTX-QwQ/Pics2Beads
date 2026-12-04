<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import type { SourceImage } from '../platform/browser'
import type { CropRegion } from '../workers/messages'

const props = defineProps<{ source: SourceImage; modelValue: CropRegion }>()
const emit = defineEmits<{ 'update:modelValue': [region: CropRegion] }>()
type Point = { x: number; y: number }
const drag = shallowRef<{ pointer: number; anchor: Point; region?: CropRegion }>()

function point(event: PointerEvent): Point {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const pixel = (ratio: number, extent: number) => Math.round(Math.min(1, Math.max(0, ratio)) * extent)
  return {
    x: pixel((event.clientX - bounds.left) / bounds.width, props.source.width),
    y: pixel((event.clientY - bounds.top) / bounds.height, props.source.height),
  }
}

function begin(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  const element = event.currentTarget as HTMLElement
  element.setPointerCapture(event.pointerId)
  drag.value = { pointer: event.pointerId, anchor: point(event) }
}

function move(event: PointerEvent) {
  const active = drag.value
  if (!active || active.pointer !== event.pointerId) return
  const { x, y } = point(event)
  const width = Math.abs(x - active.anchor.x)
  const height = Math.abs(y - active.anchor.y)
  drag.value = { ...active, region: width && height ? {
    x: Math.min(x, active.anchor.x), y: Math.min(y, active.anchor.y), width, height,
  } : undefined }
}

function finish(event: PointerEvent) {
  if (drag.value?.pointer !== event.pointerId) return
  move(event)
  if (drag.value?.region) emit('update:modelValue', drag.value.region)
  drag.value = undefined
}

function cancel(event: PointerEvent) {
  if (drag.value?.pointer === event.pointerId) drag.value = undefined
}

const frame = computed(() => {
  const { x, y, width, height } = drag.value?.region ?? props.modelValue
  if (width <= 0 || height <= 0 || x < 0 || y < 0
      || x + width > props.source.width || y + height > props.source.height) return null
  return {
    left: x / props.source.width * 100 + '%', top: y / props.source.height * 100 + '%',
    width: width / props.source.width * 100 + '%', height: height / props.source.height * 100 + '%',
  }
})
</script>

<template>
  <div class="crop-picker">
    <p>拖动原图选择范围，或在下方输入像素。</p>
    <div class="crop-surface" :style="{ width: 220 * source.width / source.height + 'px' }"
      @pointerdown="begin" @pointermove="move" @pointerup="finish"
      @pointercancel="cancel" @lostpointercapture="cancel">
      <img :src="source.previewUrl" alt="裁剪范围预览" draggable="false" />
      <span v-if="frame" class="crop-frame" :style="frame" aria-hidden="true"></span>
    </div>
  </div>
</template>

<style scoped>
.crop-picker { margin: 10px 0; text-align: center; }
.crop-picker p { margin: 0 0 8px; color: var(--secondary); font-size: 12px; text-align: left; }
.crop-surface { position: relative; display: inline-block; overflow: hidden; max-width: 100%; vertical-align: top;
  background: #ececf1; touch-action: none; cursor: crosshair; user-select: none; }
.crop-surface img { display: block; width: 100%; height: auto; pointer-events: none; }
.crop-frame { position: absolute; box-sizing: border-box; pointer-events: none; border: 2px solid #fff;
  outline: 1px solid var(--accent); outline-offset: -3px; box-shadow: 0 0 0 999px rgb(29 27 43 / 48%); }
</style>
