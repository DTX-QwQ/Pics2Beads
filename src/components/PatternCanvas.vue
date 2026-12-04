<script setup lang="ts">
import { onMounted, ref, watchPostEffect } from 'vue'
import type { Pattern } from '../models/pattern'
import { drawPatternPreview } from '../render/patternCanvas'

const props = defineProps<{ pattern: Pattern; showCodes: boolean; majorGridLines?: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const error = ref('')
function draw() {
  if (!canvas.value) return
  try {
    drawPatternPreview(canvas.value, props.pattern, props.showCodes, props.majorGridLines)
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '图纸预览绘制失败。'
  }
}
watchPostEffect(draw)
onMounted(() => { void document.fonts.ready.then(draw) })
</script>

<template>
  <canvas ref="canvas" class="pattern-canvas" role="img" :aria-label="pattern.width + ' 列、' + pattern.height + ' 行的拼豆图纸'" />
  <p v-if="error" class="error-note" role="alert">{{ error }}</p>
</template>
