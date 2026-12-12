<script setup lang="ts">
import { computed, ref } from 'vue'
import { fullCrop, validCrop } from '../platform/currentWork'
import { useWorkspaceStore } from '../stores/workspace'
import type { CropRegion } from '../workers/messages'
import CropSelector from './CropSelector.vue'
import WorkbenchDialog from './WorkbenchDialog.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const dialog = ref<InstanceType<typeof WorkbenchDialog>>()
const fields = { x: '左起点', y: '上起点', width: '宽', height: '高' } as const
const draft = ref<CropRegion>()
const valid = computed(() => !!draft.value && !!workspace.source && validCrop(draft.value, workspace.source))
const cropped = computed(() => workspace.crop?.width !== workspace.source?.width || workspace.crop?.height !== workspace.source?.height)

function open(event: MouseEvent) {
  if (!workspace.crop) return
  draft.value = { ...workspace.crop }
  dialog.value?.open(event)
}

function apply() {
  if (draft.value && valid.value && workspace.setCrop({ ...draft.value })) dialog.value?.close()
}
</script>

<template>
  <button type="button" class="view-button crop-button" :class="{ cropped }" aria-haspopup="dialog" @click="open">
    <WorkbenchIcon name="crop" :size="16" />裁剪
  </button>
  <WorkbenchDialog ref="dialog" title="裁剪区（像素）" wide>
    <form v-if="workspace.source && draft" id="crop-form" novalidate @submit.prevent="apply">
      <CropSelector v-model="draft" :source="workspace.source" />
      <div class="crop-fields">
        <label v-for="(label, key) in fields" :key="key" class="setting-field">{{ label }}
          <input :id="'crop-' + key" v-model.number="draft[key]" type="number" min="0" step="any" required />
        </label>
      </div>
      <p v-if="!valid" class="field-error" role="alert">裁剪区须位于原图内，且宽、高均大于 0。</p>
    </form>
    <template #actions>
      <button v-if="workspace.source" type="button" class="view-button reset-crop" @click="draft = fullCrop(workspace.source)">使用全图</button>
      <button class="view-button" type="button" @click="dialog?.close()">取消</button>
      <button class="replace-button" type="submit" form="crop-form" :disabled="!valid">应用裁剪</button>
    </template>
  </WorkbenchDialog>
</template>

<style scoped>
.crop-button.cropped { color: var(--accent); background: var(--tint); }
.crop-fields { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.reset-crop { margin-right: auto; }
@media (max-width: 480px) {
  .crop-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
