<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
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
const tableWrap = ref<HTMLDivElement>()
const selected = computed(() => props.usage.materials.find(item => item.index === workspace.selectedMaterialIndex))
const targets = computed(() => workspace.colorOptions.filter(item => item.index !== workspace.selectedMaterialIndex))
const pending = shallowRef<{ base: Pattern; from: Material; to: Material | null } | null>(null)

async function locate(index: number) {
  workspace.selectedMaterialIndex = index || null
  if (!index || !panel.value) return
  panel.value.open = true
  await nextTick()
  // Scroll only the material list so the canvas stays under the pointer.
  const wrap = tableWrap.value
  const row = wrap?.querySelector('.selected-material')
  if (!wrap || !row) return
  const bounds = wrap.getBoundingClientRect()
  const item = row.getBoundingClientRect()
  const top = bounds.top + (wrap.querySelector('thead')?.getBoundingClientRect().height ?? 0)
  if (item.top < top) wrap.scrollTop += item.top - top
  else if (item.bottom > bounds.bottom) wrap.scrollTop += item.bottom - bounds.bottom
}
defineExpose({ locate })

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
  <details ref="panel" open class="info-panel fold-panel material-panel">
    <summary class="panel-bar">
      <h2><WorkbenchIcon name="list" />材料清单</h2>
      <span class="material-palette">{{ usage.paletteName }}</span>
      <i class="fold-chevron" aria-hidden="true"></i>
    </summary>
    <div v-if="usage.materials.length" ref="tableWrap" class="material-table-wrap">
      <table class="material-table">
        <thead><tr><th scope="col">色号</th><th scope="col">用量（颗）</th></tr></thead>
        <tbody>
          <tr v-for="item in usage.materials" :key="item.index" :class="{ 'selected-material': workspace.selectedMaterialIndex === item.index }"
            @click="$emit('toggleMaterial', item.index)">
            <th scope="row"><button type="button" class="material-color material-ink" :aria-label="'材料色号 ' + item.code"
              :aria-pressed="workspace.selectedMaterialIndex === item.index">
              <i class="color-chip" :style="{ backgroundColor: item.hex }" aria-hidden="true"></i>
              <span class="color-identity"><strong>{{ item.code }}</strong><span v-if="item.name">{{ item.name }}</span></span>
            </button></th>
            <td>{{ numbers.format(item.count) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="no-beads">暂无用豆</p>
    <div v-if="selected" class="material-replacement">
      <span class="replacement-source"><i class="color-chip" :style="{ backgroundColor: selected.hex }" aria-hidden="true"></i>
        <strong>{{ selected.code }}</strong> {{ numbers.format(selected.count) }} 颗</span>
      <span>全部替换为</span>
      <ColorSelect label="替换色号" filter-by-usage :options="targets" :placeholder="targets.length ? '选择新色号' : '色卡仅有一个色号'"
        @preview="workspace.previewIndex = $event" @update:model-value="replaceWith" />
      <button type="button" class="view-button remove-material" @click="requestRemoval">
        <WorkbenchIcon name="eraser" :size="15" />删除色号
      </button>
    </div>
    <p v-else-if="usage.materials.length" class="material-replacement">点选色号可整图替换或删除。</p>
    <MaterialMergeDialog v-if="pending && panel" :panel="panel" :from="pending.from" :to="pending.to"
      @cancel="pending = null" @confirm="confirmReplacement" />
  </details>
</template>
