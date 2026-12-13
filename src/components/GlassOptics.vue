<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId } from 'vue'

// Only the backdrop is sampled. Text, artwork and the editor's pixels stay untouched.
const props = defineProps<{ rim: number; radius?: number; blur?: number }>()
const id = 'lens-' + useId()
const surface = ref<HTMLElement>()
const map = ref('')
let observer: ResizeObserver | undefined

function buildMap(width: number, height: number) {
  if (!width || !height) return
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 380 / Math.max(width, height))
  const w = canvas.width = Math.max(1, Math.round(width * scale))
  const h = canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const pixels = ctx.createImageData(w, h)
  const radius = Math.min(props.radius ?? height / 2, width / 2, height / 2)
  // Encode the inward normal of a rounded rectangle in R/G. A convex bevel
  // bends hardest at the very edge and becomes optically flat in the centre.
  for (let i = 0; i < w * h; i++) {
    const x = ((i % w + .5) / w - .5) * width
    const y = ((Math.floor(i / w) + .5) / h - .5) * height
    const dx = Math.sign(x) * Math.max(0, Math.abs(x) - width / 2 + radius)
    const dy = Math.sign(y) * Math.max(0, Math.abs(y) - height / 2 + radius)
    const d = Math.sqrt(dx * dx + dy * dy)
    const bend = d ? Math.max(0, 1 - Math.max(0, radius - d) / props.rim) ** 2 / d : 0
    pixels.data[i * 4] = 128 - 127 * bend * dx
    pixels.data[i * 4 + 1] = 128 - 127 * bend * dy
    pixels.data[i * 4 + 3] = 255
  }
  ctx.putImageData(pixels, 0, 0)
  map.value = canvas.toDataURL()
}

onMounted(() => {
  if (!CSS.supports('backdrop-filter', 'url(#lens)') || matchMedia('(forced-colors: active)').matches) return
  observer = new ResizeObserver(([{ contentRect }]) => buildMap(contentRect.width, contentRect.height))
  observer.observe(surface.value!)
})
onUnmounted(() => observer?.disconnect())
</script>

<template>
  <span ref="surface" class="glass-optics" aria-hidden="true"
    :style="{ '--lens-blur': (blur ?? 0) + 'px', '--bend': map ? 'url(#' + id + ')' : 'none' }">
    <svg v-if="map" width="0" height="0" focusable="false">
      <defs>
        <filter :id="id" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
          <!-- Let feImage fill the filter region. Percent lengths can resolve against the zero-sized SVG viewport. -->
          <feImage :href="map" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" :scale="rim * 2.4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  </span>
</template>

<style scoped>
.glass-optics {
  position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  -webkit-backdrop-filter: blur(var(--lens-blur));
  backdrop-filter: blur(var(--lens-blur));
}
@supports (backdrop-filter: url(#lens)) {
  .glass-optics:has(svg) { backdrop-filter: blur(var(--lens-blur)) var(--bend); }
}
@media (forced-colors: active), (prefers-reduced-transparency: reduce) {
  .glass-optics { display: none; }
}
</style>
