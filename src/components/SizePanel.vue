<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { cellsToCm, cmToCells, fullSizeCm, occupiedGridSize, type Grid } from '../models/dimensions'
import { fullCrop } from '../platform/currentWork'
import { useWorkspaceStore } from '../stores/workspace'
import type { CropRegion } from '../workers/messages'
import CropSelector from './CropSelector.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const unit = ref<'grid' | 'cm'>('grid')
const axes = { width: '宽', height: '高' } as const
const draft = ref<{ axis: keyof Grid; text: string } | null>(null)
const dimensionError = ref('')
const referenceGrids = [[16, 16], [29, 29], [52, 39], [52, 52], [104, 104]] as const
const selectedPitch = ref('')
const pitchError = ref('')
watch(() => workspace.source, () => {
  selectedPitch.value = workspace.pitchEstimated ? 'estimated'
    : [2.6, 5].includes(workspace.pitchMm) ? String(workspace.pitchMm) : 'custom'
  pitchError.value = ''
  draft.value = null
  dimensionError.value = ''
}, { immediate: true })
const cropFields = { x: '左起点', y: '上起点', width: '宽', height: '高' } as const
const cropDraft = ref<CropRegion>({ x: 0, y: 0, width: 1, height: 1 })
const cropError = ref('')
watch(() => workspace.crop, region => {
  if (region) cropDraft.value = { ...region }
  cropError.value = ''
}, { immediate: true })

const occupied = computed(() => workspace.pattern ? occupiedGridSize(workspace.pattern) : undefined)
const motifText = computed(() => {
  const prefix = workspace.reviewNeeded ? '当前图纸 · ' : ''
  if (occupied.value === null) return prefix + '暂无用豆'
  const box = occupied.value
  const pattern = workspace.pattern
  if (!box || !pattern || (box.width === pattern.width && box.height === pattern.height)) return ''
  return prefix + '图案约 ' + fullSizeCm(box.width, box.height, workspace.pitchMm)
})

function setUnit(value: 'grid' | 'cm') {
  unit.value = value
  draft.value = null
  dimensionError.value = ''
}

function dimensionValue(axis: keyof Grid) {
  if (draft.value?.axis === axis) return draft.value.text
  const cells = workspace.gridSize?.[axis] ?? 1
  return unit.value === 'grid' ? cells : cellsToCm(cells, workspace.pitchMm)
}

function editDimension(axis: keyof Grid, event: Event, finish: boolean) {
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  const cells = unit.value === 'grid' ? value : cmToCells(value, workspace.pitchMm)
  draft.value = { axis, text: input.value }
  if (cells !== null && Number.isSafeInteger(cells) && cells > 0) {
    if (workspace.gridSize?.[axis] !== cells) workspace.setGrid(axis, cells)
    dimensionError.value = ''
  } else {
    dimensionError.value = unit.value === 'cm' ? '请输入大于 0 的厘米数。' : '请输入大于 0 的整数格数。'
  }
  if (finish) {
    draft.value = null
    input.value = String(dimensionValue(axis))
    dimensionError.value = ''
  }
}

function presetGrid(size: number) {
  if (!workspace.crop) return
  workspace.aspectLocked = true
  workspace.setGrid(workspace.crop.width >= workspace.crop.height ? 'width' : 'height', size)
}

function changePitchPreset() {
  pitchError.value = ''
  if (selectedPitch.value !== 'custom') workspace.setPitch(Number(selectedPitch.value))
}

function editPitch(event: Event, finish: boolean) {
  const field = event.target as HTMLInputElement
  const mm = field.valueAsNumber
  if (Number.isFinite(mm) && mm > 0) {
    if (mm !== workspace.pitchMm || workspace.pitchEstimated) workspace.setPitch(mm)
    pitchError.value = ''
  } else {
    pitchError.value = '请输入大于 0 的格距。'
  }
  if (finish) {
    field.value = String(workspace.pitchMm)
    pitchError.value = ''
  }
}

function applyCrop() {
  if (!workspace.setCrop({ ...cropDraft.value })) cropError.value = '裁剪区须位于原图内，且宽、高均大于 0。'
}
</script>

<template>
  <details v-if="workspace.gridSize && workspace.source" open class="info-panel fold-panel">
    <summary class="panel-bar">
      <h2><WorkbenchIcon name="frame" />图纸尺寸</h2><i class="fold-chevron" aria-hidden="true"></i>
    </summary>
    <div class="grid-settings">
      <p class="size-label" id="long-edge-label">长边预设</p>
      <div class="grid-presets" role="group" aria-labelledby="long-edge-label">
        <button v-for="size in [16, 29, 52, 104]" :key="size" type="button"
          :aria-pressed="workspace.aspectLocked && Math.max(workspace.gridSize.width, workspace.gridSize.height) === size"
          :aria-label="'长边 ' + size + ' 格'" @click="presetGrid(size)">{{ size }} 格</button>
      </div>
      <div class="size-units" role="group" aria-label="尺寸输入单位">
        <button type="button" :aria-pressed="unit === 'grid'" @click="setUnit('grid')">按格数</button>
        <button type="button" :aria-pressed="unit === 'cm'" @click="setUnit('cm')">按厘米</button>
      </div>
      <div class="dimension-pair">
        <label v-for="(label, axis) in axes" :key="axis" :for="unit + '-' + axis" class="setting-field">
          {{ label }}（{{ unit === 'grid' ? '格' : 'cm' }}）
          <input :id="unit + '-' + axis" type="number" :min="unit === 'grid' ? 1 : 0" :step="unit === 'grid' ? 1 : 'any'"
            :inputmode="unit === 'grid' ? 'numeric' : 'decimal'" :value="dimensionValue(axis)"
            :aria-invalid="draft?.axis === axis && !!dimensionError"
            @input="editDimension(axis, $event, false)" @change="editDimension(axis, $event, true)"
            @blur="draft?.axis === axis && editDimension(axis, $event, true)" />
        </label>
      </div>
      <p v-if="dimensionError" class="crop-error" role="status">{{ dimensionError }}</p>
      <div class="option-switches">
        <label for="lock-aspect"><span>锁定裁剪区比例</span>
          <input id="lock-aspect" type="checkbox" :checked="workspace.aspectLocked"
            @change="workspace.lockAspect(($event.target as HTMLInputElement).checked)" />
        </label>
      </div>
      <div class="pitch-fields">
        <div class="setting-field">
          <label for="pitch-preset">每格间距</label>
          <select id="pitch-preset" v-model="selectedPitch" @change="changePitchPreset">
            <option v-if="workspace.pitchEstimated" value="estimated" disabled>暂按 2.6 mm/格估算</option>
            <option value="2.6">2.6 mm</option><option value="5">5 mm</option><option value="custom">自定义</option>
          </select>
        </div>
        <label v-if="selectedPitch === 'custom'" class="setting-field" for="pitch-mm">格距（mm）
          <input id="pitch-mm" type="number" min="0" step="any" inputmode="decimal" :value="workspace.pitchMm"
            :aria-invalid="!!pitchError" @input="editPitch($event, false)" @change="editPitch($event, true)" />
        </label>
      </div>
      <p v-if="pitchError" class="crop-error" role="status">{{ pitchError }}</p>
      <div class="size-readout" aria-live="polite">
        <p id="size-readout"><strong>{{ workspace.gridSize.width }} × {{ workspace.gridSize.height }} 格</strong><span> · 满幅约 {{ fullSizeCm(workspace.gridSize.width, workspace.gridSize.height, workspace.pitchMm) }}</span></p>
        <p v-if="motifText" id="motif-readout">{{ motifText }}</p>
      </div>
      <details class="crop-settings">
        <summary>裁剪区（像素）</summary>
        <form @submit.prevent="applyCrop">
          <CropSelector :key="workspace.source.previewUrl" v-model="cropDraft" :source="workspace.source" />
          <div class="dimension-pair">
            <label v-for="(label, key) in cropFields" :key="key" class="setting-field">{{ label }}
              <input :id="'crop-' + key" v-model.number="cropDraft[key]" type="number" min="0" step="any" required />
            </label>
          </div>
          <p v-if="cropError" class="crop-error" role="alert">{{ cropError }}</p>
          <div class="crop-actions">
            <button class="view-button" type="button" @click="workspace.setCrop(fullCrop(workspace.source))">使用全图</button>
            <button class="replace-button" type="submit">应用裁剪</button>
          </div>
        </form>
      </details>
      <details class="size-reference">
        <summary>拼板尺寸参考</summary>
        <p>格距是拼板上相邻定位柱的中心距离，同一豆径的拼板也可能有不同柱距。可实测后填入自定义格距。</p>
        <table>
          <caption>熨烫前满幅估算</caption>
          <thead><tr><th scope="col">图纸<br />格</th><th scope="col">2.6 mm/格<br />约 cm</th><th scope="col">5 mm/格<br />约 cm</th><th scope="col">满铺<br />颗</th></tr></thead>
          <tbody>
            <tr v-for="[w, h] in referenceGrids" :key="w + 'x' + h">
              <th scope="row">{{ w }} × {{ h }}</th>
              <td>{{ cellsToCm(w, 2.6) }} × {{ cellsToCm(h, 2.6) }}</td><td>{{ cellsToCm(w, 5) }} × {{ cellsToCm(h, 5) }}</td>
              <td>{{ (w * h).toLocaleString('zh-CN') }}</td>
            </tr>
          </tbody>
        </table>
        <p>熨烫后的成品尺寸以实测为准。<a href="https://www.artkalfusebeads.com/products/artkal-clear-large-square-pegboard-for-mini-2-6mm-beads-bcp01" target="_blank" rel="noopener">Artkal 拼板规格</a></p>
      </details>
    </div>
  </details>
</template>
