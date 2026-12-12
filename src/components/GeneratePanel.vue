<script setup lang="ts">
import { computed } from 'vue'
import { fullSizeCm, occupiedGridSize } from '../models/dimensions'
import { usePalettesStore } from '../stores/palettes'
import { useWorkspaceStore } from '../stores/workspace'
import WorkbenchIcon from './WorkbenchIcon.vue'

defineProps<{ issue: { id: string; message: string } | null }>()
defineEmits<{ locate: [id: string] }>()
const workspace = useWorkspaceStore()
const palettes = usePalettesStore()
const grid = computed(() => workspace.gridSize)
const occupied = computed(() => workspace.pattern ? occupiedGridSize(workspace.pattern) : undefined)
const motifText = computed(() => {
  const prefix = workspace.pendingUpdate ? '当前图纸 · ' : ''
  if (occupied.value === null) return prefix + '暂无用豆'
  const box = occupied.value
  const pattern = workspace.pattern
  if (!box || !pattern || (box.width === pattern.width && box.height === pattern.height)) return ''
  return prefix + '图案约 ' + fullSizeCm(box.width, box.height, workspace.pitchMm)
})
</script>

<template>
  <footer v-if="grid" class="generate-panel">
    <button v-if="issue" type="button" class="locate-error" @click="$emit('locate', issue.id)">
      <WorkbenchIcon name="warning" :size="16" />{{ issue.message }}<u>去修正</u>
    </button>
    <div v-else class="size-readout" aria-live="polite">
      <p id="size-readout"><strong>{{ grid.width }} × {{ grid.height }} 格</strong>
        <span> · 满幅约 {{ fullSizeCm(grid.width, grid.height, workspace.pitchMm) }}</span>
      </p>
      <p v-if="motifText" id="motif-readout">{{ motifText }}</p>
    </div>
    <p v-if="workspace.convertError" class="field-error" role="alert">{{ workspace.convertError }}</p>
    <button v-if="!workspace.pattern || workspace.edited || workspace.convertError" type="button"
      :class="workspace.pattern ? 'replace-button' : 'primary-button'"
      :disabled="!!issue || workspace.busy || workspace.converting || palettes.reading" @click="workspace.generate">
      <WorkbenchIcon :name="workspace.pattern ? 'replace' : 'grid'" :size="18" />
      {{ workspace.converting ? '生成中…' : workspace.pattern ? '重新转换' : '生成图纸' }}
    </button>
    <p v-else-if="workspace.converting" role="status">生成中…</p>
  </footer>
</template>

<style scoped>
.generate-panel {
  display: grid; gap: 10px; padding: 13px var(--panel-padding) 16px; background: var(--card);
  border-top: 1px solid var(--line); font-size: 13px; text-align: center; color: var(--secondary);
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.size-readout { line-height: 1.55; }
.size-readout strong, .size-readout span { display: inline-block; }
.size-readout strong { margin-right: 4px; font-size: 14px; color: var(--ink); font-weight: 700; }
.locate-error {
  display: flex; align-items: center; justify-content: center; gap: 6px; color: #983431;
  background: transparent; border: none; font-size: 13px; padding: 2px 0;
}
.locate-error u { white-space: nowrap; text-underline-offset: 3px; }
.field-error { max-height: 12dvh; overflow: auto; }
@media (max-height: 760px), (max-width: 800px) {
  .generate-panel { padding-block: 10px 12px; gap: 8px; }
}
@media (max-height: 480px) {
  .generate-panel { gap: 4px; padding: 5px 10px; }
  .generate-panel .primary-button { min-width: 0; min-height: 38px; padding: 6px 10px; font-size: 14px; }
}
@media (max-width: 559px) and (max-height: 480px) {
  .generate-panel { grid-template-columns: 1fr auto; align-items: center; font-size: 12px; }
  .generate-panel .primary-button svg { display: none; }
  .field-error { grid-column: 1 / -1; grid-row: 1; }
}
</style>
