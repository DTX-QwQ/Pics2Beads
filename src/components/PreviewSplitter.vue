<script setup lang="ts">
const share = defineModel<number>({ required: true })
defineEmits<{ reset: [] }>()
const min = 40, max = 85
let drag: { id: number; y: number; share: number; height: number } | null = null

function start(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  const handle = event.currentTarget as HTMLElement
  const column = handle.parentElement!
  // Include the action bar in the list's share even when a color is selected.
  const mat = column.querySelector('.editor-mat')
  const body = column.querySelector('.material-body')
  if (!mat || !body) return
  const height = mat.getBoundingClientRect().height + body.getBoundingClientRect().height
  handle.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, y: event.clientY, share: share.value, height }
}

function resize(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  const delta = (event.clientY - drag.y) / drag.height * 100
  share.value = Math.max(min, Math.min(max, drag.share + delta))
}

function stop(event: PointerEvent) {
  if (drag?.id === event.pointerId) drag = null
}

function keydown(event: KeyboardEvent) {
  switch (event.key) {
    case 'ArrowUp': share.value = Math.max(min, share.value - 5); break
    case 'ArrowDown': share.value = Math.min(max, share.value + 5); break
    case 'Home': share.value = min; break
    case 'End': share.value = max; break
    default: return
  }
  event.preventDefault()
}
</script>

<template>
  <div class="preview-splitter" tabindex="0" role="separator" aria-orientation="horizontal"
    aria-label="调整图纸预览和材料清单的高度" aria-controls="preview materials"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="Math.round(share)"
    :aria-valuetext="`图纸预览 ${Math.round(share)}%，材料清单 ${100 - Math.round(share)}%`"
    title="上下拖动调整高度，双击恢复默认比例"
    @pointerdown="start" @pointermove="resize" @pointerup="stop" @pointercancel="stop" @lostpointercapture="stop"
    @keydown="keydown" @dblclick="$emit('reset')" />
</template>

<style scoped>
.preview-splitter {
  display: grid; place-items: center; height: 22px; margin-block: calc(-1 * var(--gap));
  cursor: row-resize; touch-action: none; user-select: none; border-radius: 8px;
}
.preview-splitter::before {
  content: ''; width: 56px; height: 5px; border-radius: 10px; background: #88a7c1;
  transition: transform .18s var(--spring), background .15s;
}
.preview-splitter:is(:hover, :active, :focus-visible)::before { background: var(--accent); transform: scale(1.24); }
@media (pointer: coarse) {
  .preview-splitter { height: 30px; }
}
</style>
