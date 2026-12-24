<script setup lang="ts">
import type { EditorTool } from '../models/editing'
import { useWorkspaceStore } from '../stores/workspace'
import ColorSelect from './ColorSelect.vue'
import GlassTrack from './GlassTrack.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

defineProps<{ activeTool: EditorTool }>()
const emit = defineEmits<{ selectTool: [tool: EditorTool]; edit: [] }>()
const workspace = useWorkspaceStore()
const tools = [
  ['pointer', '指针', 'V'], ['brush', '画笔', 'B'], ['eraser', '橡皮', 'E'], ['picker', '取色', 'I'], ['pan', '平移', 'H'],
] as const satisfies readonly (readonly [EditorTool, string, string])[]
</script>

<template>
  <div class="editor-toolbar" role="group" aria-label="图纸编辑工具">
    <GlassTrack class="tool-strip" role="group" aria-label="当前工具">
      <button v-for="[id, label, key] in tools" :key="id" type="button" class="tool-button"
        :aria-pressed="activeTool === id" :title="id === 'pointer' ? '指针 (V) · 按住 Ctrl 单击可多选色块' : label + ' (' + key + ')'"
        @click="emit('selectTool', id)">
        <WorkbenchIcon :name="id" :size="17" />{{ label }}
      </button>
    </GlassTrack>
    <select v-if="workspace.tool === 'brush' || workspace.tool === 'eraser'" v-model="workspace.strokeMode"
      class="stroke-mode" aria-label="笔触模式" @change="emit('edit')">
      <option value="freehand">自由笔触</option>
      <option value="lasso">{{ workspace.tool === 'eraser' ? '圈选擦除' : '圈选填充' }}</option>
    </select>
    <ColorSelect class="brush-ink" label="画笔色号" show-label filter-by-usage :options="workspace.colorOptions"
      :model-value="workspace.brushIndex" @preview="workspace.previewIndex = $event"
      @update:model-value="workspace.selectInk($event); emit('edit')" />
    <div class="history-controls" role="group" aria-label="编辑历史">
      <button class="icon-button" type="button" aria-label="撤销" title="撤销 (Ctrl / ⌘ Z)"
        :disabled="!workspace.canUndo" @click="workspace.undo(); emit('edit')"><WorkbenchIcon name="undo" :size="17" /></button>
      <button class="icon-button" type="button" aria-label="重做" title="重做 (Ctrl / ⌘ Shift Z)"
        :disabled="!workspace.canRedo" @click="workspace.redo(); emit('edit')"><WorkbenchIcon name="redo" :size="17" /></button>
    </div>
  </div>
</template>
