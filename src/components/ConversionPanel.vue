<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { defaultSettings } from '../models/pattern'
import { useWorkspaceStore } from '../stores/workspace'
import GeneratePanel from './GeneratePanel.vue'
import PalettePanel from './PalettePanel.vue'
import SizePanel from './SizePanel.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const tabs = [{ id: 'common', label: '常用设置', icon: 'settings' }, { id: 'effects', label: '效果微调', icon: 'effects' }] as const
type Tab = typeof tabs[number]['id']
const active = ref<Tab>('common')
const collapsed = ref(false)
const sizes = ref<InstanceType<typeof SizePanel>>()
const issue = computed(() => sizes.value?.issue ?? (workspace.maxColors === null
  ? { id: 'custom-limit', message: '最多用色应为正整数' } : null))
const modes = { classic: '面积均色', clusterOutline: '色块聚类 · 保留线条' } as const
const presets = [4, 8, 16, 32, 64, 128]
const initialLimit = workspace.maxColors
const choice = ref(initialLimit === 'all' || presets.includes(Number(initialLimit)) ? String(initialLimit) : 'custom')
const customLimit = ref(String(typeof initialLimit === 'number' ? initialLimit : defaultSettings.maxColors))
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

function selectTab(id: Tab) {
  active.value = id
  collapsed.value = false
}

function tabKey(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const other = active.value === 'common' ? 'effects' : 'common'
  selectTab(event.key === 'Home' ? 'common' : event.key === 'End' ? 'effects' : other)
  document.getElementById(active.value + '-tab')?.focus()
}

async function locate(id: string) {
  selectTab('common')
  await nextTick()
  const field = document.getElementById(id)
  field?.focus({ preventScroll: true })
  field?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <aside class="inspector" :class="{ collapsed }" aria-label="转换设置">
    <header class="settings-header">
      <div role="tablist" aria-label="设置分组" @keydown="tabKey">
        <button v-for="tab in tabs" :id="tab.id + '-tab'" :key="tab.id" type="button" role="tab"
          :aria-selected="active === tab.id" :tabindex="active === tab.id ? 0 : -1"
          :aria-controls="tab.id + '-pane'" @click="selectTab(tab.id)">
          <WorkbenchIcon :name="tab.icon" :size="17" />{{ tab.label }}
        </button>
      </div>
      <button type="button" class="icon-button collapse-button" :aria-expanded="!collapsed" aria-controls="settings"
        :aria-label="collapsed ? '展开设置' : '收起设置'" @click="collapsed = !collapsed">
        <WorkbenchIcon name="chevron" :size="18" />
      </button>
    </header>
    <div id="settings">
      <div v-show="active === 'common'" id="common-pane" role="tabpanel" aria-labelledby="common-tab" tabindex="0">
        <SizePanel ref="sizes" />
        <PalettePanel>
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
            <p v-if="workspace.maxColors === null" id="limit-error" class="field-error" role="alert">请输入大于 0 的整数。</p>
          </div>
        </PalettePanel>
        <section>
          <div class="section-head">
            <h2><WorkbenchIcon name="grid" :size="18" /><label for="conversion-mode">转换模式</label></h2>
          </div>
          <select id="conversion-mode" v-model="workspace.mode">
            <option v-for="(name, value) in modes" :key="value" :value="value">{{ name }}</option>
          </select>
        </section>
      </div>
      <div v-show="active === 'effects'" id="effects-pane" role="tabpanel" aria-labelledby="effects-tab" tabindex="0">
        <p class="current-mode">当前模式<strong>{{ modes[workspace.mode] }}</strong></p>
        <section>
          <h2>色块与线条</h2>
          <div v-if="workspace.mode === 'clusterOutline'" class="cluster-settings">
            <div class="radius-readout">
              <label for="merge-radius">合并半径</label><output for="merge-radius">{{ workspace.mergeRadius.toFixed(2) }}</output>
            </div>
            <input id="merge-radius" v-model.number="workspace.mergeRadius" type="range" min="0.02" max="0.12" step="0.01"
              aria-describedby="radius-hints" />
            <div id="radius-hints" class="range-labels"><span>保留更多近色</span><span>合并更多近色</span></div>
            <div v-if="sourceClusterCount !== undefined" class="cluster-count">
              <span>源色簇数</span><strong>{{ sourceClusterCount }}</strong>
            </div>
          </div>
          <div class="option-switches">
            <label v-if="workspace.mode === 'clusterOutline'" for="protect-lines">
              <span>保护细线</span><input id="protect-lines" v-model="workspace.protectLines" type="checkbox" />
            </label>
            <label for="edge-enhancement">
              <span><span id="edge-label">边缘增强</span><small id="edge-help">按原图轮廓选色，衔接相邻格的线条。</small></span>
              <input id="edge-enhancement" v-model="workspace.edgeEnhancement" type="checkbox"
                aria-labelledby="edge-label" aria-describedby="edge-help" />
            </label>
          </div>
        </section>
        <section>
          <h2>色彩过渡</h2>
          <div class="option-switches">
            <label>
              <span><span id="dither-label">误差扩散抖动</span><small id="dither-help">渐变更平滑，也可能增加零散色点。</small></span>
              <input v-model="workspace.dither" type="checkbox" aria-labelledby="dither-label" aria-describedby="dither-help" />
            </label>
          </div>
        </section>
        <section>
          <h2>清理杂点</h2>
          <div class="option-switches">
            <label for="fix-spurs">
              <span><span id="spurs-label">修饰边缘毛刺</span><small id="spurs-help">削平轮廓上的浅凸点，沿弧线补边。</small></span>
              <input id="fix-spurs" v-model="workspace.fixSpurs" type="checkbox"
                aria-labelledby="spurs-label" aria-describedby="spurs-help" />
            </label>
            <label>
              <span><span id="cleanup-label">清理孤立杂点</span><small id="cleanup-help">用邻近格的颜色替换孤立色点。</small></span>
              <input v-model="workspace.cleanup" type="checkbox" aria-labelledby="cleanup-label" aria-describedby="cleanup-help" />
            </label>
          </div>
        </section>
      </div>
    </div>
    <GeneratePanel :issue="issue" @locate="locate" />
  </aside>
</template>

<style scoped>
.inspector {
  --panel-padding: 20px; --section-gap: 21px; --field-gap: 16px; --field-height: 40px;
  display: grid; grid-template-rows: auto minmax(0, 1fr) auto; grid-template-columns: minmax(0, 1fr);
  min-height: 0; min-width: 0; font-size: 13px; font-variant-numeric: tabular-nums;
}
.settings-header { display: flex; align-items: center; padding-inline: 12px; border-bottom: 1px solid var(--line); }
[role=tablist] { flex: 1; display: flex; }
[role=tab] {
  position: relative; display: flex; flex: 1; justify-content: center; align-items: center; gap: 7px;
  min-height: 54px; padding: 0; border: none; background: transparent; color: var(--secondary);
  font-size: 14px; font-weight: 550; outline-offset: -4px;
}
[role=tab]:hover, [role=tab][aria-selected=true] { color: var(--accent); }
[role=tab][aria-selected=true] { font-weight: 700; }
[role=tab][aria-selected=true]::after {
  content: ''; position: absolute; bottom: -1px; height: 3px; border-radius: 3px; width: 85px; background: currentColor;
}
.collapse-button { display: none; }
#settings { min-height: 0; }
[role=tabpanel] {
  height: 100%; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; outline-offset: -3px;
  padding-inline: var(--panel-padding); color: var(--secondary);
}
[role=tabpanel] > section { padding-block: var(--section-gap); }
[role=tabpanel] > section + section, .current-mode + section { border-top: 1px solid var(--line); }
.custom-limit { grid-column: 1 / -1; grid-template-columns: 1fr 1fr; align-items: center; }
.custom-limit p { grid-column: 1 / -1; }
.current-mode, .radius-readout, .range-labels, .cluster-count {
  display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
}
.current-mode { padding-block: 15px; }
.current-mode strong, .radius-readout { color: var(--ink); }
.cluster-settings { margin-top: var(--field-gap); }
.radius-readout output, .cluster-count strong { color: var(--accent); font-weight: 650; }
#merge-radius { display: block; width: 100%; min-height: 28px; margin: 0; accent-color: var(--accent); cursor: pointer; }
.range-labels { font-size: 12px; }
.cluster-count { margin-top: 7px; }
.option-switches { display: grid; gap: var(--field-gap); margin-top: var(--field-gap); }
@media (max-height: 820px) {
  .inspector { --panel-padding: 17px; --section-gap: 16px; --field-gap: 13px; --field-height: 37px; }
  #effects-pane { --section-gap: 12px; --field-gap: 10px; }
}
@media (max-height: 745px) {
  .inspector { --section-gap: 13px; --field-gap: 11px; --field-height: 35px; }
  [role=tab] { min-height: 51px; }
  .current-mode { padding-block: 10px; }
  #effects-pane { --section-gap: 11px; }
}
@media (max-width: 800px) and (min-height: 481px), (max-width: 559px) {
  .inspector { --panel-padding: 14px; --section-gap: 15px; --field-gap: 12px; --field-height: 40px; }
  .settings-header { padding-inline: 6px; }
  .collapse-button { display: inline-flex; }
  [role=tab] { min-height: 46px; }
  .collapsed { grid-template-rows: auto auto; }
  .collapsed #settings { display: none; }
  .collapsed .collapse-button { transform: rotate(180deg); }
  .collapsed .settings-header { border: none; }
}
@media (max-height: 480px) {
  [role=tab] { min-height: 40px; }
}
</style>
