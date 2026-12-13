<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { countMaterials, Material, Pattern } from '../models/pattern'
import { useWorkspaceStore } from '../stores/workspace'
import ColorSelect from './ColorSelect.vue'
import MaterialMergeDialog from './MaterialMergeDialog.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

const props = defineProps<{ pattern: Pattern; usage: ReturnType<typeof countMaterials> }>()
defineEmits<{ toggleMaterial: [index: number] }>()
const numbers = new Intl.NumberFormat('zh-CN')
const workspace = useWorkspaceStore()
const panel = ref<HTMLDetailsElement>()
const chips = ref<HTMLDivElement>()
const selected = computed(() => props.usage.materials.find(item => item.index === workspace.selectedMaterialIndex))
const targets = computed(() => workspace.colorOptions.filter(item => item.index !== workspace.selectedMaterialIndex))
const pending = shallowRef<{ base: Pattern; from: Material; to: Material | null } | null>(null)

function revealSelection() {
  // Scroll only the material list so the canvas stays under the pointer.
  const wrap = chips.value
  const chip = wrap?.querySelector('[aria-pressed="true"]')
  if (!wrap || !chip) return
  const bounds = wrap.getBoundingClientRect()
  const item = chip.getBoundingClientRect()
  if (item.top < bounds.top + 4) wrap.scrollTop += item.top - bounds.top - 4
  else if (item.bottom > bounds.bottom - 4) wrap.scrollTop += item.bottom - bounds.bottom + 4
}

watch(() => workspace.selectedMaterialIndex, index => {
  if (!index || !panel.value) return
  panel.value.open = true
  revealSelection()
}, { flush: 'post' })

watch(chips, (wrap, _, onCleanup) => {
  if (!wrap) return
  const observer = new ResizeObserver(revealSelection)
  observer.observe(wrap)
  onCleanup(() => observer.disconnect())
})

function replaceWith(index: number) {
  const from = selected.value
  const color = props.pattern.palette.colors[index - 1]
  if (!from || !color || index === from.index) return
  const to = props.usage.materials.find(item => item.index === index) ?? { ...color, index, count: 0 }
  pending.value = { base: props.pattern, from, to }
}

function requestRemoval() {
  if (selected.value) pending.value = { base: props.pattern, from: selected.value, to: null }
}

function confirmReplacement() {
  const change = pending.value
  pending.value = null
  if (change) workspace.replaceMaterial(change.base, change.from.index, change.to?.index ?? 0)
}

// Counts and indices in a confirmation belong to the exact sheet the user saw.
watch(() => props.pattern, () => { pending.value = null }, { flush: 'sync' })
</script>

<template>
  <details id="materials" ref="panel" open class="info-panel fold-panel material-panel">
    <summary class="panel-bar">
      <h2><WorkbenchIcon name="list" />材料清单</h2>
      <span v-if="usage.materials.length" class="material-hint">点选色号可整图替换或删除</span>
      <span class="material-palette">{{ usage.paletteName }}</span>
      <i class="fold-chevron" aria-hidden="true"></i>
    </summary>
    <div v-if="usage.materials.length" class="material-body">
      <div ref="chips" class="material-chips" role="group" aria-label="各色用量">
        <button v-for="item in usage.materials" :key="item.index" type="button" class="material-ink"
          :title="[item.code, item.name, item.hex].filter(Boolean).join(' · ')"
          :aria-label="`材料色号 ${item.code} ${item.name ?? ''}，${numbers.format(item.count)} 颗`"
          :aria-pressed="workspace.selectedMaterialIndex === item.index" @click="$emit('toggleMaterial', item.index)">
          <i class="color-chip" :style="{ backgroundColor: item.hex }" aria-hidden="true"></i>
          <strong>{{ item.code }}</strong>
          <span :key="item.count">{{ numbers.format(item.count) }} 颗</span>
        </button>
      </div>
      <div v-if="selected" class="material-replacement">
        <span class="replacement-source" :title="[selected.code, selected.name].filter(Boolean).join(' · ')">
          <i class="color-chip" :style="{ backgroundColor: selected.hex }" aria-hidden="true"></i>
          <strong>{{ selected.code }}</strong> {{ selected.name }} {{ numbers.format(selected.count) }} 颗
        </span>
        <ColorSelect label="替换色号" filter-by-usage :options="targets" :placeholder="targets.length ? '全部替换为' : '仅有一色'"
          @preview="workspace.previewIndex = $event" @update:model-value="replaceWith" />
        <button type="button" class="view-button remove-material" aria-label="删除色号" title="删除色号" @click="requestRemoval">
          <WorkbenchIcon name="eraser" :size="15" /><span>删除色号</span>
        </button>
      </div>
    </div>
    <p v-else class="no-beads">暂无用豆</p>
    <MaterialMergeDialog v-if="pending && panel" :panel="panel" :from="pending.from" :to="pending.to"
      @cancel="pending = null" @confirm="confirmReplacement" />
  </details>
</template>
