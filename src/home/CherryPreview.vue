<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'
import WorkbenchIcon from '../components/WorkbenchIcon.vue'
import { materials, usage } from './cherries'
import { cherryRenderer } from './drawCherries'

const props = defineProps<{ progress: number }>()
defineEmits<{ select: [index: number] }>()
const views = [
  { label: '拼豆效果', icon: 'palette', action: '查看拼豆' },
  { label: '色号图纸', icon: 'grid', action: '查看色号' },
  { label: '材料清单', icon: 'list', action: '查看材料清单' },
] as const
const canvas = useTemplateRef('canvas')
let draw: (progress: number) => void
onMounted(() => {
  draw = cherryRenderer(canvas.value!)
  draw(props.progress)
})
watch(() => props.progress, value => draw(value))
</script>

<template>
  <figure>
    <div class="artwork">
      <div class="shadow" :style="{ opacity: Math.max(0, 1 - progress * 1.8) }"></div>
      <canvas ref="canvas" width="1280" height="1120" role="img"
        :aria-label="`红樱桃 · ${views[Math.round(progress)].label} · ${usage.paletteName} · ${usage.totalBeads} 颗`" />
      <ul :aria-hidden="progress < 1.5" :style="{ opacity: Math.max(0, (progress - 1.5) * 2) }">
        <li v-for="item in materials" :key="item.index">
          <strong>{{ item.code }}</strong>
          <span>{{ item.count }} 颗</span>
        </li>
      </ul>
    </div>
    <figcaption role="group" aria-label="切换樱桃示例视图">
      <i :style="{ transform: `translateX(${Math.round(progress) * 100}%)` }"></i>
      <button v-for="(view, i) in views" :key="view.label" type="button"
        :title="view.action" :aria-pressed="Math.round(progress) === i" @click="$emit('select', i)">
        <WorkbenchIcon :name="view.icon" :size="17" />{{ view.label }}
      </button>
    </figcaption>
  </figure>
</template>

<style scoped>
figure { margin: 0; display: grid; justify-items: center; width: 100%; min-width: 0; }
.artwork { position: relative; width: min(100%, 76svh, max(320px, (100svh - 205px) / .875)); container-type: inline-size; }
canvas { display: block; width: 100%; filter: drop-shadow(1px 3px 2px #32132924) drop-shadow(5px 12px 14px #385b8521); }
.shadow {
  position: absolute; top: 89%; width: 90%; left: 5%; height: 15%;
  background: radial-gradient(ellipse, #4b7db633, transparent 68%);
}
ul {
  position: absolute; inset: 0; padding: 0; margin: 0; display: grid; list-style: none;
  font-size: 3.7cqw; font-variant-numeric: tabular-nums; color: var(--ink); pointer-events: none;
}
li { display: flex; align-items: center; justify-content: space-between; margin-inline: 3%; }
li + li { border-top: 1px solid #47658a29; }
figcaption {
  display: flex; position: relative; margin-top: clamp(12px, 3svh, 32px); padding: 5px;
  border-radius: 40px; background: #dbe7f280; border: 1px solid #fff9;
  box-shadow: inset 0 1px 3px #47648c10, 0 3px 16px #3154820a;
}
i {
  position: absolute; inset: 5px; width: calc((100% - 10px) / 3); border-radius: 30px;
  background: #fff; box-shadow: 0 2px 6px #294d7321; transition: transform .42s var(--elastic);
}
button {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  font-size: 14px; font-weight: 550; padding: 0 16px; min-height: 39px; white-space: nowrap;
  color: var(--secondary); border-radius: 30px; border: none; background: none;
}
button[aria-pressed=true], button:hover { color: var(--blue); }
@media (max-width: 900px) {
  button { font-size: 13px; padding-inline: 10px; }
}
@media (max-width: 760px), (max-width: 1024px) and (orientation: portrait) {
  .artwork { width: min(100%, 46svh, 560px, max(260px, (100svh - 504px) / .875)); }
  figcaption { margin-top: 10px; }
}
@media (max-width: 760px) and (max-height: 790px) {
  .artwork { width: min(100%, 46svh, max(226px, (100svh - 380px) / .875)); }
  figcaption { margin-top: 4px; }
}
@media (max-width: 340px) {
  button svg { display: none; }
}
</style>
