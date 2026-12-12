<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { cellsToCm, cmToCells, fitsMatrix, type Grid } from '../models/dimensions'
import { useWorkspaceStore } from '../stores/workspace'
import WorkbenchDialog from './WorkbenchDialog.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const reference = ref<InstanceType<typeof WorkbenchDialog>>()
const referenceGrids = [[16, 16], [29, 29], [52, 39], [52, 52], [104, 104]] as const
const unit = ref<'grid' | 'cm'>('grid')
const axes = { width: '宽', height: '高' } as const
const selectedPitch = ref('')
// Only uncommitted text lives here. Switching tabs or blurring an invalid field must not accept the old grid.
const drafts = ref<Partial<Record<keyof Grid, string>>>({})
const pitchDraft = ref<string>()
const pitchError = computed(() => pitchDraft.value !== undefined &&
  (!Number.isFinite(Number(pitchDraft.value)) || Number(pitchDraft.value) <= 0))

watch(() => workspace.source, () => {
  selectedPitch.value = workspace.pitchEstimated ? 'estimated'
    : [2.6, 5].includes(workspace.pitchMm) ? String(workspace.pitchMm) : 'custom'
  pitchDraft.value = undefined
}, { immediate: true })
watch(() => workspace.crop, () => { drafts.value = {} })

function toCells(text: string) {
  const value = Number(text)
  const cells = unit.value === 'grid' ? value : cmToCells(value, workspace.pitchMm)
  return cells !== null && Number.isSafeInteger(cells) && cells > 0 ? cells : null
}

function invalid(axis: keyof Grid) {
  const value = drafts.value[axis]
  return value !== undefined && toCells(value) === null
}

const issue = computed(() => {
  for (const axis of ['width', 'height'] as const) {
    if (invalid(axis)) return {
      id: unit.value + '-' + axis,
      message: axes[axis] + (unit.value === 'cm' ? '度应大于 0 cm' : '度应为正整数格数'),
    }
  }
  const grid = workspace.gridSize
  if (grid && !fitsMatrix(grid)) {
    const axis = grid.width >= grid.height ? 'width' : 'height'
    return { id: unit.value + '-' + axis, message: '格数过多，请减小宽度或高度' }
  }
  if (pitchError.value) return { id: 'pitch-mm', message: '每格间距应大于 0 mm' }
  return null
})
watch(issue, value => { workspace.invalidSize = !!value }, { flush: 'sync' })
defineExpose({ issue })

function setUnit(value: 'grid' | 'cm') {
  if (unit.value === value) return
  drafts.value = {}
  unit.value = value
}

function dimensionValue(axis: keyof Grid) {
  const cells = workspace.gridSize?.[axis] ?? 1
  return drafts.value[axis] ?? (unit.value === 'grid' ? cells : cellsToCm(cells, workspace.pitchMm))
}

function editDimension(axis: keyof Grid, event: Event) {
  const text = (event.target as HTMLInputElement).value
  drafts.value[axis] = text
  const cells = toCells(text)
  if (cells !== null && workspace.gridSize?.[axis] !== cells) workspace.setGrid(axis, cells)
}

function finishDimension(axis: keyof Grid) {
  if (!invalid(axis)) delete drafts.value[axis]
}

function presetGrid(size: number) {
  drafts.value = {}
  workspace.setGrid('longEdge', size)
}

function changePitchPreset() {
  pitchDraft.value = undefined
  if (selectedPitch.value !== 'custom') workspace.setPitch(Number(selectedPitch.value))
}

function editPitch(event: Event) {
  const field = event.target as HTMLInputElement
  pitchDraft.value = field.value
  if (!pitchError.value) workspace.setPitch(field.valueAsNumber)
}
</script>

<template>
  <section v-if="workspace.gridSize" class="grid-settings" aria-labelledby="size-title">
    <div class="section-head">
      <h2 id="size-title"><WorkbenchIcon name="frame" :size="18" />图纸尺寸</h2>
      <div class="size-units" role="group" aria-label="尺寸输入单位">
        <button type="button" :aria-pressed="unit === 'grid'" @click="setUnit('grid')">按格数</button>
        <button type="button" :aria-pressed="unit === 'cm'" @click="setUnit('cm')">按厘米</button>
      </div>
    </div>
    <div class="preset-label">
      <span id="long-edge-label">长边预设</span>
      <button type="button" class="text-action" aria-haspopup="dialog" @click="reference?.open($event)">
        <WorkbenchIcon name="ruler" :size="15" />拼板尺寸参考
      </button>
    </div>
    <div class="grid-presets" role="group" aria-labelledby="long-edge-label">
      <button v-for="size in [16, 29, 52, 104]" :key="size" type="button"
        :aria-pressed="workspace.aspectLocked && Math.max(workspace.gridSize.width, workspace.gridSize.height) === size"
        :aria-label="'长边 ' + size + ' 格'" @click="presetGrid(size)">{{ size }} 格</button>
    </div>
    <div class="dimension-pair">
      <template v-for="(label, axis) in axes" :key="axis">
        <button v-if="axis === 'height'" type="button" class="icon-button lock-aspect" id="lock-aspect"
          :aria-pressed="workspace.aspectLocked" aria-label="锁定裁剪区比例"
          :title="workspace.aspectLocked ? '已锁定裁剪区比例，点击可分别设置宽高' : '宽高独立，点击锁定裁剪区比例'"
          @click="workspace.lockAspect(!workspace.aspectLocked)">
          <WorkbenchIcon :name="workspace.aspectLocked ? 'lock' : 'unlock'" :size="18" />
        </button>
        <label class="setting-field" :for="unit + '-' + axis">
          {{ label }}（{{ unit === 'grid' ? '格' : 'cm' }}）
          <input :id="unit + '-' + axis" :key="unit" type="number" :min="unit === 'grid' ? 1 : 0"
            :step="unit === 'grid' ? 1 : 'any'" :inputmode="unit === 'grid' ? 'numeric' : 'decimal'"
            :value="dimensionValue(axis)" :aria-invalid="invalid(axis) || issue?.id === unit + '-' + axis"
            :aria-describedby="issue?.id === unit + '-' + axis ? 'size-error' : undefined"
            @input="editDimension(axis, $event)" @change="finishDimension(axis)" @blur="finishDimension(axis)" />
        </label>
      </template>
    </div>
    <p v-if="issue && issue.id !== 'pitch-mm'" id="size-error" class="field-error" role="alert">{{ issue.message }}</p>
    <div class="pitch-fields">
      <label for="pitch-preset">每格间距</label>
      <select id="pitch-preset" v-model="selectedPitch" @change="changePitchPreset">
        <option v-if="workspace.pitchEstimated" value="estimated" disabled>暂按 2.6 mm/格估算</option>
        <option value="2.6">2.6 mm</option><option value="5">5 mm</option><option value="custom">自定义</option>
      </select>
      <label v-if="selectedPitch === 'custom'" class="pitch-custom">
        <input id="pitch-mm" type="number" min="0" step="any" inputmode="decimal" aria-label="格距（mm）"
          :value="pitchDraft ?? workspace.pitchMm" :aria-invalid="pitchError" :aria-describedby="pitchError ? 'pitch-error' : undefined"
          @input="editPitch" @blur="!pitchError && (pitchDraft = undefined)" />mm
      </label>
    </div>
    <p v-if="pitchError" id="pitch-error" class="field-error" role="alert">每格间距应大于 0 mm</p>
    <WorkbenchDialog ref="reference" title="拼板尺寸参考" wide>
      <div class="size-reference">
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
      </div>
    </WorkbenchDialog>
  </section>
</template>

<style scoped>
.size-units {
  display: flex; padding: 3px; border-radius: 10px; background: #efeff5;
}
.size-units button {
  padding: 5px 11px; border: 0; border-radius: 7px; background: transparent;
  color: var(--secondary); font-size: 12px; line-height: 1.5;
}
.size-units button[aria-pressed=true] {
  background: var(--card); color: var(--accent); font-weight: 650; box-shadow: 0 1px 4px #29283a22;
}
.preset-label, .pitch-fields { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.preset-label { margin-bottom: 6px; }
.preset-label .text-action { font-size: 12px; }
.grid-presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.grid-presets button {
  min-height: var(--field-height); border: 1px solid var(--line); border-radius: 9px;
  color: var(--ink); background: var(--card); font-size: 13px; padding: 0; font-weight: 550;
}
.grid-presets button:hover { border-color: var(--accent); }
.grid-presets button[aria-pressed=true] { color: var(--accent); background: var(--tint); border-color: var(--accent); }
.dimension-pair {
  display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 5px;
  margin-block: var(--field-gap); align-items: end;
}
.lock-aspect { height: var(--field-height); }
.lock-aspect[aria-pressed=true] { color: var(--accent); background: var(--tint); }
.pitch-fields > label:first-child { flex: none; }
.pitch-fields select { flex: 1; margin-left: auto; max-width: 63%; }
.pitch-custom { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1; }
.pitch-custom input { padding-inline: 6px; }
.size-reference { overflow: auto; color: var(--secondary); }
.size-reference a { color: var(--accent); }
.size-reference table {
  width: 100%; margin-block: 14px; color: var(--ink); border-collapse: collapse;
  line-height: 1.5; font-variant-numeric: tabular-nums; white-space: nowrap;
}
.size-reference caption { text-align: left; padding-block: 6px; font-weight: 600; }
.size-reference th, .size-reference td { padding: 8px 3px; text-align: right; border-bottom: 1px solid var(--line); }
.size-reference thead { color: var(--secondary); background: #f6f6f9; }
.size-reference th:first-child { text-align: left; }
@media (max-width: 440px) {
  .size-reference table { font-size: 11px; }
  .size-units button { padding-inline: 8px; }
}
</style>
