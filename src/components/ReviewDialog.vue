<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { countMaterials, type Pattern } from '../models/pattern'
import { useWorkspaceStore } from '../stores/workspace'
import PatternCanvas from './PatternCanvas.vue'
import WorkbenchDialog from './WorkbenchDialog.vue'

const props = defineProps<{
  current: Pattern
  usage: ReturnType<typeof countMaterials>
  candidate: Pattern | null
  majorGridLines: boolean
}>()
const workspace = useWorkspaceStore()
const dialog = ref<InstanceType<typeof WorkbenchDialog>>()
const sheets = computed(() => props.candidate ? [
  { label: '当前图纸', pattern: props.current, usage: props.usage },
  { label: '新图纸', pattern: props.candidate, usage: countMaterials(props.candidate) },
] : [])

// One prompt per finished conversion. Closing it leaves the preview available in the header.
let pending: AbortController | undefined
let timer: number
function stopWaiting() {
  pending?.abort()
  window.clearTimeout(timer)
}
function open(event?: MouseEvent) {
  stopWaiting()
  dialog.value?.open(event)
}
defineExpose({ open })

function promptWhenReady() {
  // Importing a palette can finish while its manager is still open. A number field
  // can also produce several valid intermediate sizes before the user finishes.
  if (dialog.value?.visible) return
  const blocker = document.querySelector('dialog[open], .inspector input[type="number"]:focus')
  if (blocker) {
    pending = new AbortController()
    blocker.addEventListener(blocker instanceof HTMLDialogElement ? 'close' : 'blur', () => {
      // Let focus settle on the next field or a new conversion start first.
      timer = window.setTimeout(promptWhenReady, 120)
    }, { once: true, signal: pending.signal })
    return
  }
  open()
}
watch([dialog, () => props.candidate], ([target, preview], _, onCleanup) => {
  if (!target || !preview) return
  onCleanup(stopWaiting)
  promptWhenReady()
})
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <WorkbenchDialog ref="dialog" title="要更新图纸吗？" wide>
    <p v-if="candidate">应用新图纸会覆盖手工修改，无法撤销。</p>
    <p v-else-if="workspace.convertError" role="alert">{{ workspace.convertError }}</p>
    <p v-else-if="workspace.invalidSize || workspace.maxColors === null">请先修正转换设置，或保留当前图纸。</p>
    <p v-else role="status">正在生成新图纸…</p>
    <div v-if="candidate" class="comparison">
      <figure v-for="sheet in sheets" :key="sheet.label">
        <figcaption><strong>{{ sheet.label }}</strong>{{ sheet.pattern.width }} × {{ sheet.pattern.height }} 格</figcaption>
        <div class="sheet-preview">
          <PatternCanvas :pattern="sheet.pattern" :show-codes="false" :major-grid-lines="majorGridLines" />
        </div>
        <span>{{ sheet.usage.actualColors }} 色 · {{ sheet.usage.totalBeads.toLocaleString('zh-CN') }} 颗</span>
      </figure>
    </div>
    <template #actions>
      <button class="view-button" type="button" @click="workspace.keepCurrent">保留当前图纸</button>
      <button class="replace-button" type="button" :disabled="!candidate" @click="workspace.acceptCandidate">应用新图纸</button>
    </template>
  </WorkbenchDialog>
</template>

<style scoped>
.comparison {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px;
  font-variant-numeric: tabular-nums; color: var(--secondary);
}
figure { display: grid; grid-template-rows: 1fr auto auto; gap: 6px; margin: 0; text-align: center; }
figcaption { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 0 6px; }
strong { font-size: 14px; color: var(--ink); }
figure:last-child strong { color: var(--accent); }
.sheet-preview {
  display: flex; height: clamp(88px, 32dvh, 220px); min-width: 0; padding: 10px;
  border: 1px solid var(--line); border-radius: 14px; background: var(--dots) 0 0 / 16px 16px #f8fafc;
}
button { min-height: 40px; font-size: 13px; }
@media (max-width: 440px) {
  .comparison { gap: 8px; font-size: 12px; }
  figcaption { flex-direction: column; align-items: center; }
  .sheet-preview { height: 38vw; padding: 6px; }
}
@media (max-height: 400px) {
  .comparison { margin-top: 4px; }
  figure { gap: 2px; }
  .sheet-preview { height: clamp(64px, 100dvh - 252px, 32dvh); padding: 4px; }
}
</style>
