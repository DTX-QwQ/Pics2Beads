<script setup lang="ts">
import { ref } from 'vue'
import { useWorkspaceStore } from '../stores/workspace'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const presets = [4, 8, 16, 32, 64, 128]
const initialLimit = workspace.maxColors
const choice = ref(initialLimit === 'all' || presets.includes(Number(initialLimit)) ? String(initialLimit) : 'custom')
const customLimit = ref(typeof initialLimit === 'number' ? String(initialLimit) : '32')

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
        <label><span>误差扩散抖动</span><input v-model="workspace.dither" type="checkbox" /></label>
        <label><span>清理孤立杂点</span><input v-model="workspace.cleanup" type="checkbox" /></label>
      </div>
    </div>
  </details>
</template>
