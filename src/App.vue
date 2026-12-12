<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import BeadCamera from './components/BeadCamera.vue'
import ConversionPanel from './components/ConversionPanel.vue'
import SizePanel from './components/SizePanel.vue'
import MaterialList from './components/MaterialList.vue'
import PalettePanel from './components/PalettePanel.vue'
import PatternCanvas from './components/PatternCanvas.vue'
import PatternEditor from './components/PatternEditor.vue'
import WorkbenchIcon from './components/WorkbenchIcon.vue'
import { pickImage } from './platform/browser'
import { fullSizeCm } from './render/patternCanvas'
import { exportPatternPng } from './render/patternPng'
import { useWorkspaceStore } from './stores/workspace'

const workspace = useWorkspaceStore()
const { source, busy, error, pattern, gridSize, materials, converting, convertError, maxColors } = storeToRefs(workspace)
const dragDepth = ref(0)
const actualSize = ref(false)
const editor = ref<InstanceType<typeof PatternEditor>>()
const materialList = ref<InstanceType<typeof MaterialList>>()
const majorGridLines = ref(false)
const viewOriginal = ref(false)
const pickerError = ref('')
const exportError = ref('')
const exporting = ref(false)
const replaceButton = ref<HTMLButtonElement>()
const notice = computed(() => pickerError.value || error.value || convertError.value || exportError.value || workspace.storageError)
const viewingGrid = computed(() => !!pattern.value && !viewOriginal.value)
const sheetSize = computed(() => pattern.value ?? gridSize.value)
const sheetLimit = computed(() => pattern.value?.params.maxColors)
const numbers = new Intl.NumberFormat('zh-CN')
const canvasStatus = computed(() => {
  if (busy.value) return '正在读取图片…'
  if (converting.value) return '正在生成图纸…'
  if (viewingGrid.value && pattern.value) return `${pattern.value.width} × ${pattern.value.height} 格`
  return source.value ? `${source.value.width} × ${source.value.height} px` : '等待导入'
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
  actualSize.value = false
  viewOriginal.value = false
})
watch(pattern, () => { exportError.value = '' })

async function exportSheet() {
  if (!pattern.value || !workspace.sourceName || exporting.value) return
  exportError.value = ''
  exporting.value = true
  try {
    await exportPatternPng(pattern.value, workspace.sourceName, workspace.pitchMm, majorGridLines.value)
  } catch (cause) {
    exportError.value = cause instanceof Error ? cause.message : '图纸导出失败，请重试。'
  } finally {
    exporting.value = false
  }
}

function togglePreview() {
  viewOriginal.value = !viewOriginal.value
  actualSize.value = false
}

function toggleMaterial(index: number) {
  if (workspace.selectedMaterialIndex === index) {
    workspace.selectedMaterialIndex = null
    return
  }
  workspace.selectedMaterialIndex = index
  workspace.selectInk(index)
  viewOriginal.value = false
}

async function chooseFile() {
  try {
    const file = await pickImage()
    if (file) {
      pickerError.value = ''
      const firstImport = !source.value
      await workspace.importFile(file)
      if (firstImport && source.value) {
        await nextTick()
        replaceButton.value?.focus({ preventScroll: true })
      }
    }
  } catch {
    pickerError.value = '未能打开文件选择窗口。请重试，也可以把图片拖入画布。'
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
  if (file) {
    pickerError.value = ''
    void workspace.importFile(file)
  }
}
function preventFileNavigation(event: DragEvent) {
  if (isFileDrag(event)) event.preventDefault()
}
onMounted(() => {
  void workspace.restore()
  window.addEventListener('dragover', preventFileNavigation)
  window.addEventListener('drop', preventFileNavigation)
})
onUnmounted(() => {
  window.removeEventListener('dragover', preventFileNavigation)
  window.removeEventListener('drop', preventFileNavigation)
})
</script>

<template>
  <header class="app-bar">
    <div class="bar-inner">
      <div class="brand">
        <img class="brand-symbol" src="/beads.svg" alt="" width="36" height="36" />
        <span>拼豆工坊</span>
      </div>
      <span class="local-status"><i aria-hidden="true"></i>本地模式</span>
    </div>
  </header>

  <main>
    <header class="page-heading workspace-heading">
      <div>
        <h1>拼豆制图工作台</h1>
        <p v-if="source && sheetSize">{{ sheetSize.width }} × {{ sheetSize.height }} 格 · 满幅约 {{ fullSizeCm(sheetSize.width, sheetSize.height, workspace.pitchMm) }}<span class="pitch-label">（{{ workspace.pitchEstimated ? '暂按 ' : '' }}{{ workspace.pitchMm }} mm/格{{ workspace.pitchEstimated ? '估算' : '' }}）</span></p>
        <p v-else>导入本机图片，选择手头的色卡，制作拼豆图纸。</p>
      </div>
      <button v-if="pattern" type="button" class="primary-button action-button" :disabled="busy || exporting" @click="exportSheet">
        <WorkbenchIcon name="export" :size="17" />{{ exporting ? '正在导出…' : '导出图纸' }}
      </button>
      <button v-else-if="source" type="button" class="primary-button action-button"
        :disabled="busy || converting || maxColors === null" @click="workspace.generate">
        <WorkbenchIcon name="grid" :size="17" />{{ converting ? '正在生成…' : '生成图纸' }}
      </button>
    </header>

    <div class="desk">
      <div class="canvas-column">
        <section class="preview-panel" aria-labelledby="preview-title">
          <header class="panel-bar preview-bar" :class="{ 'with-totals': materials }">
            <h2 id="preview-title"><WorkbenchIcon :name="viewingGrid ? 'grid' : 'image'" />{{ viewingGrid ? '图纸预览' : '原图预览' }}</h2>
            <dl v-if="materials && sheetLimit !== undefined" class="material-totals" aria-label="图纸用量">
              <div><dt>最多用色</dt><dd>{{ sheetLimit === 'all' ? '全色' : numbers.format(sheetLimit) }}<small v-if="sheetLimit !== 'all'"> 色</small></dd></div>
              <div><dt>实际用色</dt><dd>{{ numbers.format(materials.actualColors) }}<small> 色</small></dd></div>
              <div><dt>总颗数</dt><dd>{{ numbers.format(materials.totalBeads) }}<small> 颗</small></dd></div>
            </dl>
            <button v-if="source" ref="replaceButton" type="button" class="replace-button" @click="chooseFile">
              <WorkbenchIcon name="replace" :size="16" />更换图片
            </button>
          </header>
          <div class="canvas-area" @dragenter.prevent="enter"
            @dragover.prevent @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="drop">
            <PatternEditor v-if="viewingGrid && pattern" ref="editor" :pattern="pattern" :major-grid-lines="majorGridLines"
              @inspect-material="materialList?.locate($event)" />
            <div v-else class="mat">
              <div class="ruler-origin" aria-hidden="true"><i></i></div>
              <div class="ruler ruler-top" aria-hidden="true"></div>
              <div class="ruler ruler-left" aria-hidden="true"></div>
              <div v-if="!source" class="empty-state">
                <BeadCamera />
                <h3><span class="pointer-copy">拖放图片到这里</span><span class="touch-copy">选择一张原图</span></h3>
                <p><span class="pointer-copy">或从设备中选择一张图片</span><span class="touch-copy">可从相册或本机文件中导入</span></p>
                <button type="button" class="primary-button" @click="chooseFile">
                  <WorkbenchIcon name="import" :size="18" />导入图片
                </button>
              </div>
              <div v-else class="image-viewport" :class="{ native: actualSize }">
                <img class="original" :src="source.previewUrl" :alt="source.file.name + ' 的原图预览'" />
              </div>
            </div>
            <div v-if="dragDepth > 0" class="drop-overlay">
              <span><WorkbenchIcon name="drop" />松开以导入图片</span>
            </div>
          </div>
          <footer class="canvas-footer">
            <span class="canvas-status" role="status"><i :class="{ loaded: source }" aria-hidden="true"></i>{{ canvasStatus }}</span>
            <div v-if="source" class="view-controls">
              <label v-if="viewingGrid" class="view-button grid-guide-switch" title="同时应用于预览和导出的 PNG 图纸">
                <input v-model="majorGridLines" type="checkbox" />每 5 格加粗网格线
              </label>
              <button v-if="pattern" type="button" class="view-button" @click="togglePreview">
                <WorkbenchIcon :name="viewingGrid ? 'image' : 'grid'" :size="14" />{{ viewingGrid ? '查看原图' : '查看图纸' }}
              </button>
              <button v-if="viewingGrid" type="button" class="view-button" @click="editor?.showCodes()">
                <WorkbenchIcon name="grid" :size="14" />查看色号
              </button>
              <button v-else class="view-button" type="button" :aria-pressed="actualSize" @click="actualSize = !actualSize"
                :title="actualSize ? '切换为适应画布' : '切换为原始尺寸'">
                <WorkbenchIcon name="frame" :size="14" />{{ actualSize ? '原始尺寸' : '适应画布' }}
              </button>
            </div>
            <span v-else class="canvas-mode"><WorkbenchIcon name="frame" :size="14" />适应画布</span>
          </footer>
          <p v-if="notice" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ notice }}</p>
        </section>
        <section v-if="workspace.reviewNeeded" class="info-panel candidate-panel" aria-label="确认重新转换">
          <h2>保留手工修改</h2>
          <p>画布、用量和导出沿用当前图纸。应用新图纸会替换手工修改。</p>
          <details v-if="workspace.candidatePattern" open>
            <summary>预览新图纸 · {{ workspace.candidatePattern.width }} × {{ workspace.candidatePattern.height }} 格</summary>
            <PatternCanvas :pattern="workspace.candidatePattern" :show-codes="false" :major-grid-lines="majorGridLines" />
          </details>
          <div class="review-actions">
            <button class="view-button" type="button" @click="workspace.keepCurrent">保留当前图纸</button>
            <button class="replace-button" type="button" :disabled="!workspace.candidatePattern"
              @click="workspace.acceptCandidate">应用新图纸</button>
          </div>
        </section>
        <MaterialList v-if="materials && pattern" ref="materialList" :pattern="pattern" :usage="materials" @toggle-material="toggleMaterial" />
      </div>

      <aside class="inspector">
        <PalettePanel />
        <ConversionPanel v-if="source" />
        <SizePanel v-if="source" />
        <section class="info-panel" aria-labelledby="info-title">
          <header class="panel-bar"><h2 id="info-title"><WorkbenchIcon name="info" />图片信息</h2></header>
          <div class="file-identity">
            <div class="file-icon"><WorkbenchIcon name="file" :size="24" /></div>
            <div><span class="field-label">当前文件</span><strong :title="source?.file.name">{{ source?.file.name ?? '尚未选择图片' }}</strong></div>
          </div>
          <dl class="metadata">
            <div><dt>像素尺寸</dt><dd>{{ source ? source.width + ' × ' + source.height + ' px' : '—' }}</dd></div>
            <div><dt>文件格式</dt><dd>{{ fileFormat }}</dd></div>
            <div><dt>文件大小</dt><dd>{{ fileSize }}</dd></div>
          </dl>
        </section>

        <section v-if="!source" class="guide-panel" aria-labelledby="guide-title">
          <h2 id="guide-title"><WorkbenchIcon name="import" :size="17" />导入提示</h2>
          <div class="format-list" aria-label="常用图片格式"><span>PNG</span><span>JPEG</span><span>WebP</span></div>
          <p>透明背景将以棋盘格显示。</p>
          <div class="privacy"><WorkbenchIcon name="shield" :size="15" /><span>图片和色卡均在本机处理。</span></div>
        </section>
      </aside>
    </div>
  </main>
</template>

<style scoped>
.grid-guide-switch { cursor: pointer; }
.grid-guide-switch input { margin: 0; width: 15px; height: 15px; accent-color: var(--accent); }
</style>
