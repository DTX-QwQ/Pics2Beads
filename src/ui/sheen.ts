import type { ObjectDirective } from 'vue'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function reflect(event: PointerEvent) {
  if (!event.isPrimary || reducedMotion.matches) return
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
  target.style.setProperty('--light-x', (x * 100).toFixed(1) + '%')
  target.style.setProperty('--light-y', (y * 100).toFixed(1) + '%')
}

function reset(event: PointerEvent) {
  const target = event.currentTarget as HTMLElement
  target.style.removeProperty('--light-x')
  target.style.removeProperty('--light-y')
}

// Keep pointer feedback local to the glass. Drawing and panning never drive it.
export const vSheen: ObjectDirective<HTMLElement> = {
  mounted(el) {
    el.addEventListener('pointerdown', reflect)
    el.addEventListener('pointermove', reflect)
    el.addEventListener('pointerleave', reset)
  },
  unmounted(el) {
    el.removeEventListener('pointerdown', reflect)
    el.removeEventListener('pointermove', reflect)
    el.removeEventListener('pointerleave', reset)
  },
}
