<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { SourceImage } from '../platform/browser'
import { validCrop } from '../platform/currentWork'
import type { CropRegion } from '../workers/messages'

const props = defineProps<{ source: SourceImage; modelValue: CropRegion }>()
const emit = defineEmits<{ 'update:modelValue': [region: CropRegion] }>()
const handles = ['nw', 'n', 'ne', 'w', 'move', 'e', 'sw', 's', 'se'] as const
type Handle = typeof handles[number]
const surface = ref<HTMLElement>()
const drag = shallowRef<{
  pointer: number; handle: Handle; startX: number; startY: number; original: CropRegion
}>()

function begin(event: PointerEvent, handle: Handle) {
  if (drag.value || !event.isPrimary || event.button !== 0 || !surface.value) return
  surface.value.setPointerCapture(event.pointerId)
  drag.value = {
    pointer: event.pointerId, handle, startX: event.clientX, startY: event.clientY,
    original: { ...props.modelValue },
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max))
}

function move(event: PointerEvent) {
  const active = drag.value
  if (active?.pointer !== event.pointerId || !surface.value) return
  const { original, handle } = active
  const bounds = surface.value.getBoundingClientRect()
  const dx = Math.round((event.clientX - active.startX) * props.source.width / bounds.width)
  const dy = Math.round((event.clientY - active.startY) * props.source.height / bounds.height)
  if (handle === 'move') {
    emit('update:modelValue', {
      ...original,
      x: clamp(original.x + dx, 0, props.source.width - original.width),
      y: clamp(original.y + dy, 0, props.source.height - original.height),
    })
    return
  }

  let left = original.x, top = original.y
  let right = left + original.width, bottom = top + original.height
  // Pixel inputs can also describe a fractional region. Preserve it when a drag starts.
  const minWidth = Math.min(1, original.width)
  const minHeight = Math.min(1, original.height)
  if (handle.includes('w')) left = clamp(left + dx, 0, right - minWidth)
  if (handle.includes('e')) right = clamp(right + dx, left + minWidth, props.source.width)
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - minHeight)
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + minHeight, props.source.height)
  emit('update:modelValue', { x: left, y: top, width: right - left, height: bottom - top })
}

function finish(event: PointerEvent) {
  if (drag.value?.pointer !== event.pointerId) return
  move(event)
  drag.value = undefined
}

function cancel(event: PointerEvent) {
  if (drag.value?.pointer !== event.pointerId) return
  emit('update:modelValue', drag.value.original)
  drag.value = undefined
}

const frame = computed(() => {
  if (!validCrop(props.modelValue, props.source)) return null
  const { x, y, width, height } = props.modelValue
  return {
    left: x / props.source.width * 100 + '%', top: y / props.source.height * 100 + '%',
    width: width / props.source.width * 100 + '%', height: height / props.source.height * 100 + '%',
  }
})
</script>

<template>
  <div class="crop-picker">
    <p>拖动边缘或四角调整范围，拖动框内移动选区。</p>
    <div class="crop-stage">
      <div ref="surface" class="crop-surface" :style="{ width: 220 * source.width / source.height + 'px' }"
        @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel">
        <img :src="source.previewUrl" alt="裁剪范围预览" draggable="false" />
        <template v-if="frame">
          <div class="crop-mask" aria-hidden="true">
            <span class="crop-outline" :style="frame"></span>
          </div>
          <div class="crop-frame" :style="frame" aria-hidden="true">
            <div class="crop-controls">
              <span v-for="handle in handles" :key="handle" class="crop-handle" :class="'handle-' + handle"
                @pointerdown.prevent="begin($event, handle)"></span>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.crop-picker { --reach: 12px; margin: 10px 0; }
.crop-picker p { margin: 0 0 8px; color: var(--secondary); font-size: 12px; }
.crop-stage { display: flex; justify-content: center; padding: var(--reach); border-radius: 8px; background: #ececf1; }
.crop-surface { position: relative; max-width: 100%; user-select: none; }
.crop-surface img { display: block; width: 100%; height: auto; pointer-events: none; }
.crop-mask { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.crop-outline { position: absolute; outline: 1px solid white; outline-offset: -1px;
  box-shadow: 0 0 0 100vmax rgb(29 27 43 / 52%), inset 0 0 0 2px rgb(29 27 43 / 50%); }
.crop-frame { position: absolute; pointer-events: none; }
.crop-controls {
  position: absolute; inset: calc(-1 * var(--reach)); display: grid;
  /* Keep opposite handles separate, even when the selection is only one source pixel. */
  --track: min(calc(2 * var(--reach)), calc((100% + var(--reach)) / 3));
  grid-template-columns: var(--track) 1fr var(--track);
  grid-template-rows: var(--track) 1fr var(--track);
}
.crop-handle { position: relative; min-width: 0; min-height: 0; pointer-events: auto; touch-action: none; }
.handle-nw, .handle-se { cursor: nwse-resize; }
.handle-ne, .handle-sw { cursor: nesw-resize; }
.handle-n, .handle-s { cursor: ns-resize; }
.handle-w, .handle-e { cursor: ew-resize; }
.handle-move { cursor: grab; }
.handle-move:active { cursor: grabbing; }
.crop-handle::after { content: ''; position: absolute; pointer-events: none; border: 0 solid white;
  filter: drop-shadow(0 0 1px #29283a); }
.handle-move::after { display: none; }
.handle-nw::after, .handle-ne::after, .handle-sw::after, .handle-se::after {
  width: min(10px, calc(100% - var(--reach))); height: min(10px, calc(100% - var(--reach)));
}
.handle-nw::after, .handle-ne::after { top: calc(var(--reach) - 1px); border-top-width: 3px; }
.handle-sw::after, .handle-se::after { bottom: calc(var(--reach) - 1px); border-bottom-width: 3px; }
.handle-nw::after, .handle-sw::after { left: calc(var(--reach) - 1px); border-left-width: 3px; }
.handle-ne::after, .handle-se::after { right: calc(var(--reach) - 1px); border-right-width: 3px; }
.handle-n::after, .handle-s::after { left: 50%; translate: -50% 0; width: min(16px, 100%); border-top-width: 3px; }
.handle-w::after, .handle-e::after { top: 50%; translate: 0 -50%; height: min(16px, 100%); border-left-width: 3px; }
.handle-n::after { top: calc(var(--reach) - 1px); }
.handle-s::after { bottom: calc(var(--reach) - 1px); }
.handle-w::after { left: calc(var(--reach) - 1px); }
.handle-e::after { right: calc(var(--reach) - 1px); }
@media (pointer: coarse) { .crop-picker { --reach: 16px; } }
</style>
