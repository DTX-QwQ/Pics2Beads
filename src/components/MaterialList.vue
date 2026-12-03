<script setup lang="ts">
import type { countMaterials } from '../models/pattern'
import WorkbenchIcon from './WorkbenchIcon.vue'

defineProps<{ usage: ReturnType<typeof countMaterials> }>()
const numbers = new Intl.NumberFormat('zh-CN')
</script>

<template>
  <details open class="info-panel fold-panel material-panel">
    <summary class="panel-bar">
      <h2><WorkbenchIcon name="list" />材料清单</h2>
      <span class="material-palette">{{ usage.paletteName }}</span>
      <i class="fold-chevron" aria-hidden="true"></i>
    </summary>
    <div v-if="usage.materials.length" class="material-table-wrap">
      <table class="material-table">
        <thead><tr><th scope="col">色号</th><th scope="col">用量（颗）</th></tr></thead>
        <tbody>
          <tr v-for="item in usage.materials" :key="item.index">
            <th scope="row"><span class="material-color"><i class="color-chip" :style="{ backgroundColor: item.hex }" aria-hidden="true"></i>
              <span class="color-identity"><strong>{{ item.code }}</strong><span v-if="item.name">{{ item.name }}</span></span>
            </span></th>
            <td>{{ numbers.format(item.count) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="no-beads">暂无用豆</p>
  </details>
</template>
