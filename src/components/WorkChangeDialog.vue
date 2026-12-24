<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWorkspaceStore } from '../stores/workspace'
import WorkbenchDialog from './WorkbenchDialog.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const props = defineProps<{ save: () => Promise<boolean>; saveError: string }>()
const emit = defineEmits<{ exit: []; replace: [file?: File] }>()
const workspace = useWorkspaceStore()
const dialog = ref<InstanceType<typeof WorkbenchDialog>>()
const exiting = ref(false)
const saving = ref(false)
const message = ref('')
let dropped: File | undefined
const invalid = computed(() => !workspace.pattern && (workspace.invalidSize || workspace.maxColors === null))

function open(action: 'exit' | 'replace', file?: File) {
  exiting.value = action === 'exit'
  dropped = file
  message.value = ''
  dialog.value?.open()
}
defineExpose({ open })

function proceed() {
  dialog.value?.close()
  if (exiting.value) emit('exit')
  else emit('replace', dropped)
}

async function saveAndProceed() {
  if (saving.value) return
  saving.value = true
  message.value = ''
  try {
    // An imported image needs its first matrix to be saved as a portable work.
    if (!workspace.pattern) await workspace.generate()
    if (!workspace.pattern) {
      message.value = workspace.convertError || '暂时无法生成图纸，请检查转换设置后重试。'
      return
    }
    if (!await props.save()) {
      message.value = props.saveError || '已取消保存，当前作品仍在工作台中。'
      return
    }
    proceed()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <WorkbenchDialog ref="dialog" :title="exiting ? '退出前保存当前作品吗？' : '换图前保存当前作品吗？'"
    :locked="saving" @closed="dropped = undefined">
    <div class="work-summary">
      <WorkbenchIcon :name="workspace.pattern ? 'grid' : 'image'" :size="20" />
      <strong>{{ workspace.sourceName ?? workspace.source?.file.name }}</strong>
      <span v-if="workspace.pattern">{{ workspace.pattern.width }} × {{ workspace.pattern.height }} 格</span>
    </div>
    <p v-if="invalid">请先修正转换设置，再生成并保存作品。</p>
    <p v-else-if="!workspace.pattern">选择「生成并保存」会按当前设置生成图纸，连同原图一起保存。</p>
    <template v-else>
      <p>{{ exiting ? '退出会清除本机自动存档。' : '新图纸会替换本机自动存档。' }}保存作品文件后可随时重新打开。</p>
      <p v-if="workspace.pendingUpdate">只保存已确认的图纸，包含手工修改。</p>
    </template>
    <p v-if="message" class="error-note" role="alert">{{ message }}</p>
    <template #actions>
      <div class="change-actions">
        <button class="view-button" type="button" :disabled="saving" @click="dialog?.close()">取消</button>
        <button class="view-button discard" type="button" :disabled="saving" @click="proceed">不保存</button>
        <button class="primary-button" type="button" :disabled="saving || invalid || (!workspace.pattern && workspace.converting)"
          @click="saveAndProceed">
          {{ saving ? '保存中…' : !workspace.pattern ? '生成并保存' : exiting ? '保存并退出' : '保存并更换' }}
        </button>
      </div>
    </template>
  </WorkbenchDialog>
</template>

<style scoped>
.work-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-bottom: 10px; }
.work-summary svg { flex: none; color: var(--accent); }
strong { flex: 1; min-width: 6em; font-size: 14px; }
span { color: var(--secondary); font-variant-numeric: tabular-nums; }
p + p { margin-top: 6px; }
.change-actions { display: flex; width: 100%; gap: 6px; align-items: center; }
button { min-height: 40px; font-size: 13px; }
.discard { margin-left: auto; color: #9c3e42; }
.discard:hover { background: #faebed; }
.primary-button { min-width: 0; padding: 8px 15px; }
@media (max-width: 320px) {
  .change-actions { gap: 2px; }
  button { padding-inline: 5px; }
  .primary-button { padding-inline: 9px; }
}
</style>
