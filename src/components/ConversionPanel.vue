<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { defaultSettings } from '../models/pattern'
import { useWorkspaceStore } from '../stores/workspace'
import GeneratePanel from './GeneratePanel.vue'
import GlassTrack from './GlassTrack.vue'
import PalettePanel from './PalettePanel.vue'
import SizePanel from './SizePanel.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const workspace = useWorkspaceStore()
const adjustingRadius = defineModel<boolean>('adjustingRadius', { required: true })
const tabs = [{ id: 'common', label: '常用设置', icon: 'settings' }, { id: 'effects', label: '效果微调', icon: 'effects' }] as const
type Tab = typeof tabs[number]['id']
const active = ref<Tab>('common')
const collapsed = ref(false)
const sizes = ref<InstanceType<typeof SizePanel>>()
const issue = computed(() => sizes.value?.issue ?? (workspace.maxColors === null
  ? { id: 'custom-limit', message: '最多用色应为正整数' } : null))
const modes = { classic: '面积均色', clusterOutline: '色块聚类 · 保留线条' } as const
const presets = [4, 8, 16, 32, 64, 128]
const radiusMin = 0.02
const radiusMax = 0.12
const radiusFill = computed(() => (workspace.mergeRadius - radiusMin) / (radiusMax - radiusMin) * 100 + '%')
const initialLimit = workspace.maxColors
const choice = ref(initialLimit === 'all' || presets.includes(Number(initialLimit)) ? String(initialLimit) : 'custom')
const customLimit = ref(String(typeof initialLimit === 'number' ? initialLimit : defaultSettings.maxColors))
const sourceClusterCount = computed<number | undefined>(previous => {
  if (workspace.reviewNeeded && workspace.converting) return previous
  return (workspace.reviewNeeded ? workspace.candidatePattern : workspace.pattern)?.sourceClusterCount
})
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

function finishNumber(event: KeyboardEvent) {
  const field = event.target
  if (workspace.reviewNeeded && !event.isComposing && field instanceof HTMLInputElement && field.type === 'number') field.blur()
}

// Android can send a range input at touch-down, before it recognises a vertical scroll.
let radiusTouch: { id: number; x: number; y: number; value: number } | null = null

function trackRadiusTouch(event: PointerEvent) {
  if (event.type === 'pointerdown' && event.pointerType === 'touch' && event.isPrimary) {
    radiusTouch = { id: event.pointerId, x: event.clientX, y: event.clientY, value: workspace.mergeRadius }
    return
  }
  if (radiusTouch?.id !== event.pointerId) return
  if (event.type === 'pointermove') {
    const dx = Math.abs(event.clientX - radiusTouch.x)
    if (dx < 5 || dx <= Math.abs(event.clientY - radiusTouch.y)) return
  }
  if (event.type !== 'pointercancel') workspace.mergeRadius = radiusTouch.value
  radiusTouch = null
}

function inputRadius(event: Event) {
  const slider = event.currentTarget as HTMLInputElement
  if (radiusTouch) {
    radiusTouch.value = slider.valueAsNumber
    slider.valueAsNumber = workspace.mergeRadius
    return
  }
  adjustingRadius.value = true
  workspace.mergeRadius = slider.valueAsNumber
}

// Keep the original arrow-key increment. Shift + arrow uses the range's fine step.
function stepRadius(event: KeyboardEvent) {
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
  const direction = ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1
    : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 0
  if (!direction) return
  event.preventDefault()
  const next = workspace.mergeRadius + direction * 0.01
  workspace.mergeRadius = Number(Math.max(radiusMin, Math.min(radiusMax, next)).toFixed(4))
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
  <aside class="inspector" :class="{ collapsed }" aria-label="转换设置" @keydown.enter="finishNumber">
    <header class="settings-header">
      <GlassTrack role="tablist" aria-label="设置分组" @keydown="tabKey">
        <button v-for="tab in tabs" :id="tab.id + '-tab'" :key="tab.id" type="button" role="tab"
          :aria-selected="active === tab.id" :tabindex="active === tab.id ? 0 : -1"
          :aria-controls="tab.id + '-pane'" @click="selectTab(tab.id)">
          <WorkbenchIcon :name="tab.icon" :size="17" />{{ tab.label }}
        </button>
      </GlassTrack>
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
              <label for="merge-radius">合并半径</label><output for="merge-radius">{{ workspace.mergeRadius.toFixed(4) }}</output>
            </div>
            <input id="merge-radius" :value="workspace.mergeRadius" type="range" :min="radiusMin" :max="radiusMax" step="0.0001"
              :style="{ '--fill': radiusFill }" @keydown="stepRadius"
              @pointerdown="trackRadiusTouch" @pointermove="trackRadiusTouch"
              @pointerup="trackRadiusTouch" @pointercancel="trackRadiusTouch"
              @input="inputRadius" @change="adjustingRadius = false"
              @lostpointercapture="adjustingRadius = false" @blur="adjustingRadius = false"
              aria-describedby="radius-hints" />
            <div id="radius-hints" class="range-labels"><span>保留更多近色</span><span>合并更多近色</span></div>
            <div v-if="sourceClusterCount !== undefined || workspace.reviewNeeded" class="cluster-count">
              <span>源色簇数</span><strong>{{ sourceClusterCount ?? '—' }}</strong>
            </div>
          </div>
          <div class="setting-field line-effect">
            <label for="edge-enhancement">边缘增强</label>
            <select id="edge-enhancement" v-model="workspace.edgeEffect" aria-describedby="edge-help">
              <option value="off">关闭</option>
              <option value="original">原有增强</option>
              <option value="rotSprite">RotSprite 轮廓</option>
              <option value="both">两者叠加</option>
            </select>
            <small id="edge-help">沿原图衔接斜线和转角，让眼线更连贯。</small>
          </div>
          <div class="setting-field line-effect">
            <label for="detail-protection">细节保护</label>
            <select id="detail-protection" v-model="workspace.detailEffect" aria-describedby="detail-help">
              <option value="off">关闭</option>
              <option v-if="workspace.mode === 'clusterOutline'" value="original">原有保护细线</option>
              <option value="rotSprite">RotSprite 单点恢复</option>
              <option v-if="workspace.mode === 'clusterOutline'" value="both">两者叠加</option>
            </select>
            <small id="detail-help">{{ workspace.mode === 'classic' ? '尝试用一颗豆还原缩图时丢失的高光。' : '保留细笔画，或用一颗豆还原眼中的高光。' }}</small>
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
.settings-header { display: flex; align-items: center; gap: 6px; padding: 10px 12px 0; }
[role=tablist] { flex: 1; }
[role=tab] {
  display: flex; justify-content: center; align-items: center; gap: 7px;
  min-height: 36px; padding: 0; font-size: 14px; font-weight: 550; outline-offset: 0;
}
.collapse-button { display: none; transition: transform .4s var(--elastic); }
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
#merge-radius {
  display: block; width: 100%; height: 34px; margin: 0; cursor: pointer; appearance: none;
  border-radius: 16px; touch-action: pan-y;
  /* The thumb centre travels between the half-width insets. */
  background: linear-gradient(90deg, #50a8ed var(--fill), #d4e4f3 var(--fill)) center / calc(100% - 24px) 6px no-repeat;
  --knob: #fff;
  --knob-opacity: 1;
  --knob-shadow: var(--glass-edge), 0 2px 6px #124b8252;
}
#merge-radius:active {
  --knob: #bfe6ff;
  --knob-opacity: .78;
  --knob-shadow: var(--glass-edge), 0 4px 10px #1763a961;
}
#merge-radius::-webkit-slider-thumb {
  appearance: none; width: 24px; height: 24px; border: 1px solid #fff; border-radius: 50%;
  box-shadow: var(--knob-shadow); background: var(--thumb-glint) var(--knob); opacity: var(--knob-opacity);
}
#merge-radius::-moz-range-thumb {
  width: 22px; height: 22px; border: 1px solid #fff; border-radius: 50%;
  box-shadow: var(--knob-shadow); background: var(--thumb-glint) var(--knob); opacity: var(--knob-opacity);
}
@media (prefers-reduced-motion: no-preference) {
  #merge-radius::-webkit-slider-thumb { transition: transform .38s var(--elastic), var(--thumb-transition); }
  #merge-radius::-moz-range-thumb { transition: transform .38s var(--elastic), var(--thumb-transition); }
  #merge-radius:active::-webkit-slider-thumb { transform: scale(1.38, 1.14); }
  #merge-radius:active::-moz-range-thumb { transform: scale(1.38, 1.14); }
}
@media (forced-colors: active) {
  #merge-radius { appearance: auto; }
  #merge-radius::-webkit-slider-thumb { appearance: auto; }
}
.range-labels { font-size: 12px; }
.cluster-count { margin-top: 7px; }
.line-effect { margin-top: var(--field-gap); }
.line-effect label { color: var(--ink); font-size: 14px; font-weight: 550; }
.line-effect small { font-size: 12px; line-height: 1.5; }
.option-switches { display: grid; gap: var(--field-gap); margin-top: var(--field-gap); }
@media (max-height: 820px) {
  .inspector { --panel-padding: 17px; --section-gap: 16px; --field-gap: 13px; --field-height: 37px; }
  #effects-pane { --section-gap: 12px; --field-gap: 10px; }
}
@media (max-height: 745px) {
  .inspector { --section-gap: 13px; --field-gap: 11px; --field-height: 35px; }
  [role=tab] { min-height: 33px; }
  .current-mode { padding-block: 10px; }
  #effects-pane { --section-gap: 11px; }
}
@media (max-width: 800px) and (min-height: 481px), (max-width: 559px) {
  .inspector { --panel-padding: 14px; --section-gap: 15px; --field-gap: 12px; --field-height: 40px; }
  .settings-header { padding: 6px 7px 2px; }
  .collapse-button { display: inline-flex; }
  [role=tab] { min-height: 38px; }
  .collapsed { grid-template-rows: auto auto; }
  .collapsed #settings { display: none; }
  .collapsed .collapse-button { transform: rotate(180deg); }
  .collapsed .settings-header { border: none; }
}
@media (max-height: 480px) {
  .settings-header { padding-top: 4px; }
  [role=tab] { min-height: 30px; }
}
</style>
