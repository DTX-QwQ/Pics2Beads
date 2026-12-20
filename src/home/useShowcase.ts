import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'

// Leave scrolling to the browser. The extra height below the sticky stage is
// also the distance used by the scene buttons, including after a resize.
export function useShowcase() {
  const story = useTemplateRef<HTMLElement>('story')
  const stage = useTemplateRef<HTMLElement>('stage')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const manual = ref(reduced.matches)
  const progress = ref(0)
  const active = computed(() => Math.round(progress.value))
  const scrolled = ref(false)
  let frame = 0
  let guideTop: number | undefined

  function distance() {
    return (story.value!.offsetHeight - stage.value!.offsetHeight) / 2
  }

  function update() {
    frame = 0
    const { top, bottom } = story.value!.getBoundingClientRect()
    guideTop = bottom < window.innerHeight / 2 ? bottom : undefined
    scrolled.value = window.scrollY > 10
    if (manual.value) return
    const step = distance()
    if (!step) return
    // Leave a reading interval around each stop. A wheel tick or short swipe
    // should be able to land on a complete chart without pixel-perfect aim.
    const position = -top / step
    const start = position < 1 ? 0 : 1
    const travel = (position - start - (start ? .15 : 0)) / .83
    progress.value = start + Math.max(0, Math.min(1, travel))
  }

  function requestUpdate() {
    if (!frame) frame = requestAnimationFrame(update)
  }

  function resize() {
    // A pinned scene taller than the screen would hide the view controls.
    const compact = reduced.matches || stage.value!.offsetHeight > window.innerHeight + 1
    if (compact !== manual.value) {
      manual.value = compact
      progress.value = active.value
      // Collapsing the scroll track must not skip the selected scene or
      // send someone reading the guide back into the demo on rotation.
      const offset = guideTop
      nextTick(() => {
        if (!story.value) return
        const top = offset === undefined ? distance() * active.value : story.value.offsetHeight - offset
        window.scrollTo({ top, behavior: 'instant' })
      })
    }
    requestUpdate()
  }

  function select(index: number, navigate = false) {
    if (manual.value) {
      progress.value = index
      if (!navigate) return
    }
    if (location.hash === '#guide') history.replaceState(history.state, '', location.pathname + location.search)
    window.scrollTo({
      top: story.value!.getBoundingClientRect().top + window.scrollY + distance() * index,
      behavior: manual.value ? 'instant' : 'smooth',
    })
  }

  const observer = new ResizeObserver(resize)
  onMounted(() => {
    observer.observe(stage.value!)
    reduced.addEventListener('change', resize)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', requestUpdate, { passive: true })
    resize()
  })
  onUnmounted(() => {
    observer.disconnect()
    reduced.removeEventListener('change', resize)
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', requestUpdate)
    cancelAnimationFrame(frame)
  })
  return { progress, active, scrolled, manual, select }
}
