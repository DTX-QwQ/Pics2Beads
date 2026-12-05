<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useWorkspaceStore } from '../stores/workspace'

import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const presets = [4, 8, 16, 32, 64, 128]
const initialLimit = workspace.maxColors
const choice = ref(initialLimit === 'all' || presets.includes(Number(initialLimit)) ? String(initialLimit) : 'custom')
const customLimit = ref(typeof initialLimit === 'number' ? String(initialLimit) : '32')
const sourceClusterCount = computed(() => (workspace.reviewNeeded ? workspace.candidatePattern : workspace.pattern)?.sourceClusterCount)
watch(() => workspace.maxColors, value => {
  if (value === null || (choice.value === 'custom' && Number(customLimit.value) === value)) return
  choice.value = value === 'all' || presets.includes(value) ? String(value) : 'custom'
  if (typeof value === 'number') customLimit.value = String(value)
})
function updateLimit() {
  if (choice.value === 'all') {
    workspace.maxColors = 'all'
    return
  }
  const limit = Number(choice.value === 'custom' ? customLimit.value : choice.value)
  workspace.maxColors = Number.isSafeInteger(limit) && limit > 0 ? limit : null
}

function editCustomLimit(event: Event) {
  customLimit.value = (event.target as HTMLInputElement).value
  updateLimit()
}
</script>

<template>
  <details open class="info-panel fold-panel">
    <summary class="panel-bar">
      <h2><WorkbenchIcon name="settings" />转换参数</h2>
      <i class="fold-chevron" aria-hidden="true"></i>
    </summary>
    <div class="conversion-body">
      <div class="setting-field">
        <label for="conversion-mode">转换模式</label>
        <select id="conversion-mode" v-model="workspace.mode">
          <option value="classic">面积均色</option>
          <option value="clusterOutline">色块聚类 · 保留线条</option>
        </select>
      </div>
      <div v-if="workspace.mode === 'clusterOutline'" class="cluster-settings">
        <div class="radius-readout">
          <label for="merge-radius">合并半径</label><output for="merge-radius">{{ workspace.mergeRadius.toFixed(2) }}</output>
        </div>
        <input id="merge-radius" v-model.number="workspace.mergeRadius" type="range" min="0.02" max="0.12" step="0.01" />
        <div class="range-labels"><span>保留更多近色</span><span>合并更多近色</span></div>
        <div class="option-switches">
          <label for="protect-lines"><span>保护细线</span><input id="protect-lines" v-model="workspace.protectLines" type="checkbox" /></label>
        </div>
        <div v-if="sourceClusterCount !== undefined" class="cluster-count">
          <span>源色簇数</span><strong>{{ sourceClusterCount }}</strong>
        </div>
      </div>
      <div class="setting-field">
        <label for="color-limit">最多用色</label>
        <select id="color-limit" v-model="choice" @change="updateLimit">
          <option v-for="k in presets" :key="k" :value="String(k)">{{ k }} 色</option>
          <option value="all">全色</option>
          <option value="custom">自定义</option>
        </select>
      </div>
      <div v-if="choice === 'custom'" class="setting-field custom-limit">
        <label for="custom-limit">自定义上限</label>
        <input id="custom-limit" :value="customLimit" type="number" min="1" step="1" inputmode="numeric"
          :aria-invalid="workspace.maxColors === null" :aria-describedby="workspace.maxColors === null ? 'limit-error' : undefined"
          @input="editCustomLimit" />
        <p v-if="workspace.maxColors === null" id="limit-error" role="status">请输入大于 0 的整数。</p>
      </div>
      <div class="option-switches">
        <label for="edge-enhancement">
          <span><span id="edge-label">边缘增强</span><small id="edge-help">按原图轮廓选色，衔接相邻格的线条。</small></span>
          <input id="edge-enhancement" v-model="workspace.edgeEnhancement" type="checkbox"
            aria-labelledby="edge-label" aria-describedby="edge-help" />
        </label>
        <label><span>误差扩散抖动</span><input v-model="workspace.dither" type="checkbox" /></label>
        <label for="fix-spurs">
          <span><span id="spurs-label">修整边缘毛刺</span><small id="spurs-help">削平浅凸点，沿原图弧线加宽短凸边。</small></span>
          <input id="fix-spurs" v-model="workspace.fixSpurs" type="checkbox"
            aria-labelledby="spurs-label" aria-describedby="spurs-help" />
        </label>
        <label><span>清理孤立杂点</span><input v-model="workspace.cleanup" type="checkbox" /></label>
      </div>
      <button v-if="workspace.pattern && (workspace.edited || workspace.convertError)" type="button" class="replace-button recalculate"
        :disabled="workspace.maxColors === null || workspace.converting"
        @click="workspace.generate"><WorkbenchIcon name="replace" :size="15" />重新转换</button>
    </div>
  </details>
</template>
