<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useWorkspaceStore } from '../stores/workspace'
import ColorSelect from './ColorSelect.vue'

const workspace = useWorkspaceStore()
const conflict = computed(() => workspace.colorConflict)
const ink = computed(() => conflict.value?.base.palette.colors[conflict.value.color - 1])
const materials = computed(() => workspace.materials?.materials ?? [])
const replacement = ref(materials.value[0]?.index)
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog v-if="conflict && ink" ref="dialog" class="limit-dialog" aria-labelledby="limit-title" aria-describedby="limit-detail"
    @cancel.prevent="workspace.resolveColorConflict('cancel')">
    <h2 id="limit-title">这笔会超过用色上限</h2>
    <p id="limit-detail">画入 <i class="inline-chip" :style="{ backgroundColor: ink.hex }"></i> <strong>{{ ink.code }}</strong>
      后共用 {{ conflict.requiredColors }} 色，当前上限为 {{ conflict.base.params.maxColors }} 色。</p>
    <div class="setting-field">
      <span>整张图纸中要替换的色号</span>
      <ColorSelect v-model="replacement" label="整张图纸中要替换的色号" :options="materials"
        @preview="workspace.previewIndex = $event" />
    </div>
    <p>选「替换已有色」会将该色的全部豆子换成 {{ ink.code }}，并应用本笔。</p>
    <div class="limit-actions">
      <button type="button" class="view-button" autofocus @click="workspace.resolveColorConflict('cancel')">取消</button>
      <button type="button" class="replace-button" @click="workspace.resolveColorConflict('replace', replacement)">替换已有色</button>
      <button type="button" class="primary-button action-button" @click="workspace.resolveColorConflict('raise')">调高到 {{ conflict.requiredColors }} 色</button>
    </div>
  </dialog>
</template>
