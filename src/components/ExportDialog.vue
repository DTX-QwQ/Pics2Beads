<script setup lang="ts">
import { ref } from 'vue'
import { saveFile } from '../platform/files'
import { vSheen } from '../ui/sheen'
import { exportFile, type ExportSheet } from '../render/patternExport'
import WorkbenchIcon from './WorkbenchIcon.vue'

const props = defineProps<{ sheet: ExportSheet; sourceName?: string; disabled: boolean; pending: boolean }>()
const dialog = ref<HTMLDialogElement>()
const exporting = ref('')
const error = ref('')
let request = 0
const formats = [
  { id: 'png', icon: 'grid', name: 'PNG 图纸', detail: '整张网格、单格色号和图例' },
  { id: 'pdf', icon: 'file', name: 'PDF 图纸', detail: '适合 A4 打印，大图附分区详图' },
  { id: 'csv', icon: 'list', name: 'CSV 备料清单', detail: '色卡名称、色号和各色颗数' },
] as const

function open() {
  error.value = ''
  dialog.value?.showModal()
}

function cancel() {
  request++
  exporting.value = ''
  dialog.value?.close()
}

async function download(format: typeof formats[number]['id']) {
  if (exporting.value) return
  const id = ++request
  exporting.value = format
  error.value = ''
  try {
    const file = await exportFile(format, props.sheet, props.sourceName)
    if (id !== request || !dialog.value?.open) return
    const saved = await saveFile(file.blob, file.name)
    if (saved && id === request) dialog.value?.close()
  } catch (cause) {
    if (id !== request) return
    error.value = cause instanceof Error && cause.name === 'Error' ? cause.message : '导出失败，请刷新页面后重试。'
  } finally {
    if (id === request) exporting.value = ''
  }
}
</script>

<template>
  <button v-sheen type="button" class="primary-button action-button" :disabled="disabled" aria-haspopup="dialog" @click="open">
    <WorkbenchIcon name="export" :size="17" />导出图纸
  </button>
  <Teleport to="body">
    <dialog ref="dialog" class="limit-dialog export-dialog" aria-labelledby="export-title" aria-describedby="export-summary"
      @cancel.prevent="cancel">
      <header>
        <h2 id="export-title">导出图纸</h2>
        <button type="button" class="view-button" @click="cancel">取消</button>
      </header>
      <p id="export-summary">
        <span class="palette-name">
          {{ sheet.usage.paletteName }}
          <span v-if="sheet.usage.actualColors" class="swatch-strip" aria-hidden="true">
            <i v-for="item in sheet.usage.materials.slice(0, 8)" :key="item.index" :style="{ background: item.hex }"></i>
          </span>
        </span>
        {{ sheet.pattern.width }} × {{ sheet.pattern.height }} 格 · 实际 {{ sheet.usage.actualColors }} 色 · 共 {{ sheet.usage.totalBeads.toLocaleString('zh-CN') }} 颗
        <strong v-if="pending">仅导出已确认的图纸，保留手工修改。</strong>
      </p>
      <div class="format-choices" :aria-busy="!!exporting">
        <button v-for="item in formats" :key="item.id" type="button" :disabled="!!exporting"
          :aria-label="'导出 ' + item.name" @click="download(item.id)">
          <WorkbenchIcon :name="item.icon" :size="22" />
          <span>{{ item.name }}<small>{{ exporting === item.id ? '正在导出…' : item.detail }}</small></span>
          <WorkbenchIcon name="export" :size="17" />
        </button>
      </div>
      <p v-if="error" role="alert" class="error-note">{{ error }}</p>
    </dialog>
  </Teleport>
</template>

<style scoped>
.export-dialog { padding: 16px 20px 12px; font-variant-numeric: tabular-nums; }
header, .palette-name { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.view-button { min-height: 38px; font-size: 14px; }
.palette-name { justify-content: flex-start; color: var(--ink); font-size: 14px; font-weight: 600; margin-bottom: 3px; }
.swatch-strip { flex: none; height: 12px; margin: 0; }
.swatch-strip i { width: 12px; flex: none; }
strong { display: block; color: var(--accent); margin-top: 6px; }
.format-choices { border-top: 1px solid var(--line); padding-top: 6px; }
.format-choices button {
  display: grid; width: 100%; grid-template-columns: auto 1fr auto; gap: 13px; align-items: center;
  padding: 13px 9px; text-align: left; background: transparent; border: 0; border-radius: 12px;
  color: var(--accent); font-size: 15px; font-weight: 650; transition: background .15s;
}
.format-choices button:is(:hover, :focus-visible) { background: #ffffffa8; box-shadow: var(--glass-edge); }
.format-choices button svg:last-child { transition: transform .38s var(--elastic); }
.format-choices button:is(:hover, :focus-visible) svg:last-child { transform: translateY(3px); }
.format-choices span { color: var(--ink); }
small { display: block; margin-top: 3px; color: var(--secondary); font-weight: 400; font-size: 12px; }
button:disabled { opacity: .65; cursor: progress; }
.export-dialog .error-note { color: #88332c; }
</style>
