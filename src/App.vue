<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import BeadCamera from './components/BeadCamera.vue'
import PalettePanel from './components/PalettePanel.vue'
import WorkbenchIcon from './components/WorkbenchIcon.vue'
import { pickImage } from './platform/browser'
import { useWorkspaceStore } from './stores/workspace'

const workspace = useWorkspaceStore()
const { source, busy, error } = storeToRefs(workspace)
const dragDepth = ref(0)
const actualSize = ref(false)
const pickerError = ref('')
const replaceButton = ref<HTMLButtonElement>()
const notice = computed(() => pickerError.value || error.value)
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

watch(source, () => { actualSize.value = false })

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
    <div class="page-heading">
      <h1>原图工作台</h1>
      <p>导入本机图片，选择手头的拼豆色卡。</p>
    </div>

    <div class="desk">
      <section class="preview-panel" aria-labelledby="preview-title">
        <header class="panel-bar">
          <h2 id="preview-title"><WorkbenchIcon name="image" />原图预览</h2>
          <button v-if="source" ref="replaceButton" type="button" class="replace-button" @click="chooseFile">
            <WorkbenchIcon name="replace" :size="16" />更换图片
          </button>
        </header>
        <div class="mat" :class="{ dragging: dragDepth > 0 }" @dragenter.prevent="enter"
          @dragover.prevent @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="drop">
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
          <div v-if="dragDepth > 0" class="drop-overlay">
            <span><WorkbenchIcon name="drop" />松开以导入图片</span>
          </div>
        </div>
        <footer class="canvas-footer">
          <span class="canvas-status" role="status"><i :class="{ loaded: source }" aria-hidden="true"></i>{{ busy ? '正在读取图片…' : source ? source.width + ' × ' + source.height + ' px' : '等待导入' }}</span>
          <button v-if="source" class="view-button" type="button" :aria-pressed="actualSize" @click="actualSize = !actualSize"
            :title="actualSize ? '切换为适应画布' : '切换为原始尺寸'">
            <WorkbenchIcon name="frame" :size="14" />{{ actualSize ? '原始尺寸' : '适应画布' }}
          </button>
          <span v-else class="canvas-mode"><WorkbenchIcon name="frame" :size="14" />适应画布</span>
        </footer>
        <p v-if="notice" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ notice }}</p>
      </section>

      <aside class="inspector">
        <PalettePanel />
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

        <section class="guide-panel" aria-labelledby="guide-title">
          <h2 id="guide-title"><WorkbenchIcon name="import" :size="17" />导入提示</h2>
          <div class="format-list" aria-label="常用图片格式"><span>PNG</span><span>JPEG</span><span>WebP</span></div>
          <p>透明背景将以棋盘格显示。</p>
          <div class="privacy"><WorkbenchIcon name="shield" :size="15" /><span>图片和色卡均在本机处理。</span></div>
        </section>
      </aside>
    </div>
  </main>
</template>
