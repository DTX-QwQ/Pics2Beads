<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import CropAction from './components/CropAction.vue'
import ImportArea from './components/ImportArea.vue'
import OriginalPreview from './components/OriginalPreview.vue'
import WorkbenchDialog from './components/WorkbenchDialog.vue'
import WorkChangeDialog from './components/WorkChangeDialog.vue'
import ConversionPanel from './components/ConversionPanel.vue'
import ExportDialog from './components/ExportDialog.vue'
import MaterialList from './components/MaterialList.vue'
import PatternEditor from './components/PatternEditor.vue'
import PreviewSplitter from './components/PreviewSplitter.vue'
import ReviewDialog from './components/ReviewDialog.vue'
import WorkbenchIcon from './components/WorkbenchIcon.vue'
import { nativeApp, pickImage, pickWorkFile } from './platform/files'
import { prepareOffline } from './platform/offline'
import { saveWorkFile } from './platform/workFile'
import { fullSizeCm } from './models/dimensions'
import { useWorkspaceStore } from './stores/workspace'
import { vSheen } from './ui/sheen'

const workspace = useWorkspaceStore()
const { source, busy, error, pattern, materials } = storeToRefs(workspace)
const dragDepth = ref(0)
const fileInfo = ref<InstanceType<typeof WorkbenchDialog>>()
const change = ref<InstanceType<typeof WorkChangeDialog>>()
const review = ref<InstanceType<typeof ReviewDialog>>()
const editor = ref<InstanceType<typeof PatternEditor>>()
const defaultPreviewShare = 75
const previewShare = ref(defaultPreviewShare)
const adjustingRadius = ref(false)
const majorGridLines = ref(false)
const viewOriginal = ref(false)
const pickerError = ref('')
const workFileError = ref('')
const downloading = ref(false)
const offlineStatus = ref('')
const replaceButton = ref<HTMLButtonElement>()
const notice = computed(() => workFileError.value || pickerError.value || error.value || workspace.storageError)
const viewingGrid = computed(() => !!pattern.value && !viewOriginal.value)
const sheetLimit = computed(() => pattern.value?.params.maxColors)
const reviewPreview = computed(() => workspace.invalidSize || adjustingRadius.value ? null : workspace.candidatePattern)
const numbers = new Intl.NumberFormat('zh-CN')
// Small images may finish converting between two input events in the same drag.
const pendingUpdate = computed(() => workspace.pendingUpdate || (!!pattern.value && adjustingRadius.value))
const workStatus = computed(() => {
  if (!pattern.value) return '本地模式'
  if (pendingUpdate.value) return '图纸待更新'
  if (workspace.saving) return '正在自动保存'
  return workspace.storageError ? '自动保存失败' : '已自动保存'
})
const fileFormat = computed(() => {
  const file = source.value?.file
  if (!file) return '—'
  const subtype = file.type.split('/')[1]?.split('+')[0]
  return subtype?.toUpperCase() || file.name.split('.').slice(1).pop()?.toUpperCase() || '未知'
})
const fileSize = computed(() => {
  if (!source.value) return '—'
  const bytes = source.value.file.size
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return Number((bytes / 1024).toFixed(1)) + ' KB'
  return Number((bytes / 1024 ** 2).toFixed(2)) + ' MB'
})

watch(source, () => {
  viewOriginal.value = false
})
watch(pattern, () => {
  workFileError.value = ''
})

async function openWork() {
  try {
    const file = await pickWorkFile()
    if (!file) return
    pickerError.value = ''
    workFileError.value = ''
    await workspace.restore(file)
  } catch (cause) {
    const detail = cause instanceof Error && !(cause instanceof DOMException) ? cause.message : '请重新选择文件。'
    workFileError.value = '无法打开作品。' + detail
  }
}

async function downloadWork() {
  const work = workspace.snapshot()
  if (!work || downloading.value) return false
  downloading.value = true
  workFileError.value = ''
  try {
    return await saveWorkFile(work)
  } catch (cause) {
    workFileError.value = nativeApp && cause instanceof Error ? cause.message : '无法保存作品，请检查原图是否可读和保存权限。'
    return false
  } finally {
    downloading.value = false
  }
}

function exitWork() {
  pickerError.value = workFileError.value = ''
  adjustingRadius.value = majorGridLines.value = false
  previewShare.value = defaultPreviewShare
  void workspace.exitWork()
  window.scrollTo(0, 0)
}

function togglePreview() {
  viewOriginal.value = !viewOriginal.value
}

function toggleMaterial(index: number, source: 'pointer' | 'list' = 'list') {
  if (!index || workspace.selectedMaterialIndex === index) {
    workspace.selectedMaterialIndex = null
    return
  }
  workspace.selectedMaterialIndex = index
  if (source === 'pointer') return
  workspace.selectInk(index)
  viewOriginal.value = false
}

async function importImage(file: File) {
  pickerError.value = ''
  workFileError.value = ''
  const firstImport = !source.value
  await workspace.importFile(file)
  if (firstImport && source.value) {
    await nextTick()
    replaceButton.value?.focus({ preventScroll: true })
  }
}

async function chooseFile() {
  try {
    const file = await pickImage()
    if (file) await importImage(file)
  } catch (cause) {
    pickerError.value = nativeApp && cause instanceof Error ? cause.message : '未能打开文件选择窗口，请重试。'
  }
}

function isFileDrag(event: DragEvent) {
  return event.dataTransfer?.types.includes('Files')
}
function enter(event: DragEvent) {
  if (isFileDrag(event)) dragDepth.value++
}
function drop(event: DragEvent) {
  dragDepth.value = 0
  const file = event.dataTransfer?.files[0]
  if (!file || busy.value || downloading.value) return
  if (source.value) change.value?.open('replace', file)
  else void importImage(file)
}
function preventFileNavigation(event: DragEvent) {
  if (isFileDrag(event)) event.preventDefault()
}
onMounted(() => {
  void workspace.restore()
  if (!nativeApp && import.meta.env.PROD && ['http:', 'https:'].includes(location.protocol)) {
    offlineStatus.value = '正在缓存…'
    prepareOffline().then(
      () => { offlineStatus.value = '可离线使用' },
      () => { offlineStatus.value = '离线未就绪' },
    )
  }
  window.addEventListener('dragover', preventFileNavigation)
  window.addEventListener('drop', preventFileNavigation)
})
onUnmounted(() => {
  window.removeEventListener('dragover', preventFileNavigation)
  window.removeEventListener('drop', preventFileNavigation)
})
</script>

<template>
  <div v-if="!source" class="studio-background" aria-hidden="true"></div>
  <header class="app-bar" :class="{ landing: !source }">
    <div class="bar-inner" :class="{ 'has-sheet': pattern }">
      <div class="bar-start">
        <div class="brand">
          <img class="brand-symbol" src="/beads.svg" alt="" width="36" height="36" />
          <span>拼豆工坊<small v-if="offlineStatus" role="status" class="offline-status"
            :title="offlineStatus === '离线未就绪' ? '请联网后在 HTTPS 或本机地址刷新重试' : undefined">{{ offlineStatus }}</small></span>
        </div>
        <div v-if="source" class="source-actions" role="group" aria-label="切换作品">
          <button class="view-button exit-button" type="button" aria-label="退出作品" title="退出作品" aria-haspopup="dialog"
            :disabled="busy || downloading" @click="change?.open('exit')">
            <WorkbenchIcon name="exit" :size="17" /><span>退出作品</span>
          </button>
          <button ref="replaceButton" class="view-button" type="button" aria-label="更换图片" title="更换图片" aria-haspopup="dialog"
            :disabled="busy || downloading" @click="change?.open('replace')">
            <WorkbenchIcon name="replace" :size="17" /><span>更换图片</span>
          </button>
        </div>
      </div>
      <button v-if="source" class="view-button file-button" type="button" aria-haspopup="dialog"
        :title="source.file.name" :aria-label="'图片信息，' + source.file.name" @click="fileInfo?.open($event)">
        <span>{{ source.file.name }}</span><WorkbenchIcon name="info" :size="16" />
      </button>
      <div class="work-actions" role="group" aria-label="作品文件">
        <span class="local-status" role="status"
          :class="{ pending: pendingUpdate, failed: pattern && workspace.storageError && !pendingUpdate }"
          :title="pendingUpdate ? '保存和导出仍使用已确认的图纸' : '当前图纸仅自动保存在本机工作台中'">
          <i aria-hidden="true"></i>
          <button v-if="workspace.reviewNeeded" type="button" aria-haspopup="dialog" title="查看重算预览"
            :aria-label="workStatus + '，查看重算预览'" @click="review?.open($event)">{{ workStatus }}</button>
          <template v-else>{{ workStatus }}</template>
        </span>
        <button v-sheen type="button" class="view-button" aria-label="打开作品" title="打开作品" @click="openWork">
          <WorkbenchIcon name="folder" :size="17" /><span>打开作品</span>
        </button>
        <button v-if="pattern" type="button" class="view-button" :disabled="downloading || busy"
          :aria-label="downloading ? '保存中…' : '保存作品'"
          title="另存已确认的图纸、色卡和原图" @click="downloadWork">
          <WorkbenchIcon name="save" :size="17" /><span>{{ downloading ? '保存中…' : '保存作品' }}</span>
        </button>
        <ExportDialog v-if="pattern && materials" :disabled="busy" :pending="workspace.pendingUpdate"
          :source-name="workspace.sourceName" :sheet="{ pattern, usage: materials, pitchMm: workspace.pitchMm, majorGridLines }" />
      </div>
    </div>
    <WorkChangeDialog v-if="source" ref="change" :save="downloadWork" :save-error="workFileError"
      @exit="exitWork" @replace="file => file ? importImage(file) : chooseFile()" />
    <WorkbenchDialog v-if="source" ref="fileInfo" title="图片信息">
      <div class="file-identity">
        <WorkbenchIcon name="file" :size="22" /><strong>{{ source.file.name }}</strong>
      </div>
      <dl class="metadata">
        <div><dt>像素尺寸</dt><dd>{{ source.width }} × {{ source.height }} px</dd></div>
        <div><dt>文件格式</dt><dd>{{ fileFormat }}</dd></div>
        <div><dt>文件大小</dt><dd>{{ fileSize }}</dd></div>
      </dl>
    </WorkbenchDialog>
  </header>

  <main :class="{ welcome: !source, 'has-result': pattern }"
    @dragenter.prevent="enter" @dragover.prevent @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="drop">
    <ImportArea v-if="!source" :busy="busy" :notice="notice" @choose="chooseFile" />
    <div v-else class="desk">
      <div class="canvas-column" :style="{ '--preview-share': previewShare / 100 }">
        <section id="preview" class="preview-panel" aria-labelledby="preview-title">
          <header class="panel-bar preview-bar" :class="{ 'with-totals': materials }">
            <h2 id="preview-title">
              <WorkbenchIcon :name="viewingGrid ? 'grid' : 'image'" :size="18" />{{ viewingGrid ? '图纸预览' : '原图预览' }}
            </h2>
            <dl v-if="materials && sheetLimit !== undefined" class="material-totals" aria-label="图纸用量">
              <div><dt>最多用色</dt><dd>{{ sheetLimit === 'all' ? '全色' : numbers.format(sheetLimit) }}<small v-if="sheetLimit !== 'all'"> 色</small></dd></div>
              <div><dt>实际用色</dt><dd :key="materials.actualColors">{{ numbers.format(materials.actualColors) }}<small> 色</small></dd></div>
              <div><dt>总颗数</dt><dd :key="materials.totalBeads">{{ numbers.format(materials.totalBeads) }}<small> 颗</small></dd></div>
            </dl>
            <div class="preview-actions">
              <CropAction :key="source.previewUrl" />
            </div>
          </header>
          <div class="canvas-area">
            <template v-if="pattern">
              <PatternEditor ref="editor" v-model:view-original="viewOriginal" :pattern="pattern" :major-grid-lines="majorGridLines"
                @inspect-material="toggleMaterial($event, 'pointer')" />
              <footer class="canvas-footer">
                <span class="canvas-status" role="status">{{ pattern.width }} × {{ pattern.height }} 格 · 满幅约
                  {{ fullSizeCm(pattern.width, pattern.height, workspace.pitchMm) }}</span>
                <div class="view-controls">
                  <label class="view-button grid-guide-switch" title="同时应用于预览和导出的 PNG、PDF 图纸">
                    <input v-model="majorGridLines" type="checkbox" />每 5 格加粗网格线
                  </label>
                  <button type="button" class="view-button compare-button" :class="{ comparing: viewOriginal }"
                    :title="viewOriginal ? '在当前位置查看图纸' : '在当前位置对照图纸使用的原图'" @click="togglePreview">
                    <WorkbenchIcon :name="viewOriginal ? 'grid' : 'image'" :size="14" />{{ viewOriginal ? '查看图纸' : '查看原图' }}
                  </button>
                  <button type="button" class="view-button" @click="editor?.showCodes()">
                    <WorkbenchIcon name="grid" :size="14" />查看色号
                  </button>
                </div>
              </footer>
            </template>
            <OriginalPreview v-else-if="workspace.crop" :key="source.previewUrl" :source="source" :crop="workspace.crop" />
          </div>
          <p v-if="notice" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ notice }}</p>
        </section>
        <PreviewSplitter v-if="materials?.actualColors" v-model="previewShare" @reset="previewShare = defaultPreviewShare" />
        <MaterialList v-if="materials && pattern" :pattern="pattern" :usage="materials" @toggle-material="toggleMaterial" />
      </div>

      <ConversionPanel v-model:adjusting-radius="adjustingRadius" />
      <ReviewDialog v-if="workspace.reviewNeeded && pattern && materials" ref="review"
        :current="pattern" :usage="materials" :candidate="reviewPreview" :major-grid-lines="majorGridLines" />
    </div>
    <div v-if="dragDepth > 0" class="drop-overlay">
      <span><WorkbenchIcon name="drop" />松开以导入图片</span>
    </div>
  </main>
</template>

<style scoped>
.grid-guide-switch { cursor: pointer; }
.grid-guide-switch input { margin: 0; width: 15px; height: 15px; accent-color: var(--accent); }
.compare-button { white-space: nowrap; }
.compare-button.comparing { color: var(--active-ink); background: var(--tint); box-shadow: var(--glass-edge); }
</style>
