<script setup lang="ts">
import { onMounted, onUnmounted, onUpdated, ref } from 'vue'
import GlassOptics from './GlassOptics.vue'

// The native buttons remain the source of selection, focus and keyboard behaviour.
const track = ref<HTMLElement>()
const lens = ref<HTMLElement>()
let selected: HTMLElement | null = null
let drag: { id: number; x: number; moving: boolean; origin: HTMLButtonElement } | undefined
const observer = new ResizeObserver(sync)

function fitLens(el: HTMLElement, option: HTMLElement) {
  el.hidden = false
  el.style.width = option.offsetWidth + 'px'
  el.style.height = option.offsetHeight + 'px'
  el.style.top = option.offsetTop + 'px'
  el.style.translate = option.offsetLeft + 'px'
}

function sync() {
  const el = lens.value
  if (!el || !track.value || drag?.moving) return
  const option = track.value.querySelector<HTMLElement>(':scope > button:is([aria-selected=true],[aria-pressed=true])')
  el.hidden = !option
  if (option && option.offsetWidth) {
    fitLens(el, option)
    if (option !== selected && selected && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.animate([{ scale: '1' }, { scale: '1.14 1.19', offset: .32 }, { scale: '.97 1.02', offset: .72 }, { scale: '1' }],
        { duration: 390, easing: 'ease-out' })
    }
  }
  selected = option
}

function start(event: PointerEvent) {
  const origin = (event.target as Element).closest('button')
  if (!event.isPrimary || event.button !== 0 || !origin) return
  drag = { id: event.pointerId, x: event.clientX, moving: false, origin }
}

function move(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId || !event.buttons) return
  const host = track.value!
  if (!drag.moving) {
    if (Math.abs(event.clientX - drag.x) < 5) return
    if (!selected) fitLens(lens.value!, drag.origin)
    drag.moving = true
    // Transfer capture only after a drag, so a normal tap still clicks its button.
    host.setPointerCapture(event.pointerId)
    host.classList.add('dragging')
  }
  const el = lens.value!
  const x = event.clientX - host.getBoundingClientRect().left - el.offsetWidth / 2
  el.style.translate = Math.max(0, Math.min(x, host.clientWidth - el.offsetWidth)) + 'px'
}

function finish(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  const moving = drag.moving
  drag = undefined
  if (!moving) return
  const host = track.value!
  host.classList.remove('dragging')
  const rect = host.getBoundingClientRect()
  if (event.type === 'pointerup' && event.clientY >= rect.top - 12 && event.clientY <= rect.bottom + 12) {
    const options = Array.from(host.querySelectorAll('button'))
    const distance = (button: HTMLElement) => Math.abs(button.offsetLeft + button.offsetWidth / 2 - event.clientX + rect.left)
    const closest = options.reduce((a, b) => distance(a) < distance(b) ? a : b)
    closest.focus({ preventScroll: true })
    closest.click()
  }
  // Let Vue reflect the new selection before the lens snaps to it.
  if (host.isConnected) queueMicrotask(sync)
}

onMounted(() => {
  sync()
  observer.observe(track.value!)
})
onUpdated(sync)
onUnmounted(() => observer.disconnect())
</script>

<template>
  <div ref="track" class="glass-track" @pointerdown="start" @pointermove="move" @pointerup="finish"
    @pointercancel="finish" @lostpointercapture.self="finish">
    <span ref="lens" class="travel-lens" aria-hidden="true" hidden><GlassOptics :rim="6" /></span>
    <slot />
  </div>
</template>

<style scoped>
.glass-track {
  display: flex; align-items: center; position: relative; isolation: isolate; gap: 2px; padding: 4px;
  border-radius: 99px; background: linear-gradient(110deg, #a6cbef52, #c6e2fa66);
  box-shadow: inset 0 1px 3px #224e791c, 0 1px 0 #fff9;
  touch-action: pan-y pinch-zoom; user-select: none;
}
.glass-track :slotted(button) {
  position: relative; flex: 1 1 0; white-space: nowrap; border: none; border-radius: 99px;
  background: transparent; color: var(--secondary); transition: color .15s; touch-action: pan-y pinch-zoom;
}
.glass-track :slotted(button:hover) { color: var(--accent); }
.glass-track :slotted(button:is([aria-selected=true], [aria-pressed=true])) { color: var(--active-ink); font-weight: 720; }
.travel-lens {
  position: absolute; left: 0; z-index: -1; pointer-events: none; border-radius: 99px;
  transition: translate .44s var(--elastic), width .36s var(--elastic), transform .35s var(--elastic);
  box-shadow: var(--glass-edge), 0 2px 5px #22558d26, 0 0 0 1px #4485c222;
}
/* Keep the highlights in place and interpolate the glass tint below them. */
.travel-lens::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: linear-gradient(155deg, #ffffffbb, transparent 48%, #ffffff78) #f5fbff;
  box-shadow: inset 0 0 6px #fffe, inset 0 -2px 4px #68b1ed59, 0 2px 4px #2765a000;
  transition: var(--thumb-transition);
}
.glass-track:has(button:active) .travel-lens, .dragging .travel-lens { transform: scale(1.07, 1.17); }
.dragging .travel-lens { transition: translate .065s ease-out, transform .25s var(--spring); }
.dragging .travel-lens::after {
  background-color: var(--sky); opacity: .52;
  box-shadow: inset 0 0 5px white, inset 0 -3px 7px #438fda88, 0 5px 12px #16518445;
}
@media (forced-colors: active) {
  .travel-lens { outline: 2px solid Highlight; }
}
</style>
