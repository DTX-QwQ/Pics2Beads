<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import mardLicenseUrl from '../data/MARD-LICENSE.txt?url&no-inline'
import { mardSource, usePalettesStore } from '../stores/palettes'
import WorkbenchIcon from './WorkbenchIcon.vue'

const store = usePalettesStore()
const { current, selectedIndex, palettes, reading, error } = storeToRefs(store)
const selection = computed({ get: () => selectedIndex.value, set: store.select })

// Show a cross-section of the card while keeping the full list in its original order.
const samples = computed(() => {
  const colors = current.value.colors
  if (colors.length <= 12) return colors
  return Array.from({ length: 12 }, (_, i) => colors[Math.round(i * (colors.length - 1) / 11)])
})
</script>

<template>
  <section class="palette-panel" aria-labelledby="palette-title">
    <header class="panel-bar">
      <h2 id="palette-title"><WorkbenchIcon name="palette" />拼豆色卡</h2>
      <button type="button" class="replace-button" @click="store.importPalette">
        <WorkbenchIcon name="import" :size="15" />导入色卡
      </button>
    </header>
    <div class="palette-body">
      <label class="field-label" for="active-palette">当前色卡</label>
      <select id="active-palette" v-model="selection">
        <optgroup label="内置色卡"><option :value="0">{{ palettes[0].name }}</option></optgroup>
        <optgroup v-if="palettes.length > 1" label="自定义色卡">
          <option v-for="(card, i) in palettes.slice(1)" :key="i + 1" :value="i + 1">
            {{ card.name }}（{{ card.version }}）
          </option>
        </optgroup>
      </select>
      <div class="palette-meta">
        <span>{{ selectedIndex === 0 ? mardSource.label : '自定义色卡' }}</span>
        <span>版本 {{ current.version }}</span>
      </div>
      <div class="swatch-strip" aria-hidden="true">
        <i v-for="color in samples" :key="color.code" :style="{ backgroundColor: color.hex }" />
      </div>
      <details class="swatch-book">
        <summary>
          <span>查看色号</span>
          <span class="swatch-count">{{ current.colors.length }} 色 <i aria-hidden="true"></i></span>
        </summary>
        <ol :key="selectedIndex" class="swatch-list" :aria-label="current.name + '色号列表'" tabindex="0">
          <li v-for="color in current.colors" :key="color.code">
            <i class="color-chip" :style="{ backgroundColor: color.hex }" aria-hidden="true"></i>
            <span class="color-identity">
              <strong>{{ color.code }}</strong><span v-if="color.name">{{ color.name }}</span>
            </span>
            <code>{{ color.hex }}</code>
          </li>
        </ol>
        <p v-if="selectedIndex === 0" class="palette-source">
          <a :href="mardSource.url" target="_blank" rel="noopener noreferrer">数据来源</a>
          <a :href="mardLicenseUrl" target="_blank" rel="noopener">{{ mardSource.license }} 许可</a>
        </p>
      </details>
    </div>
    <p v-if="reading" class="palette-progress" role="status">正在读取色卡…</p>
    <p v-if="error" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ error }}</p>
  </section>
</template>
