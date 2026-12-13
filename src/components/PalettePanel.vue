<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import mardLicenseUrl from '../data/MARD-LICENSE.txt?url&no-inline'
import { mardSource, usePalettesStore } from '../stores/palettes'
import WorkbenchIcon from './WorkbenchIcon.vue'
import WorkbenchDialog from './WorkbenchDialog.vue'

defineProps<{ compact?: boolean }>()
const manager = ref<InstanceType<typeof WorkbenchDialog>>()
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
  <section class="palette-panel" :class="{ compact }" aria-label="配色">
    <div class="section-head">
      <h2 v-if="!compact"><WorkbenchIcon name="palette" :size="18" />配色</h2>
      <button type="button" class="text-action" aria-haspopup="dialog" @click="manager?.open($event)">管理色卡</button>
    </div>
    <div class="palette-fields">
      <div class="setting-field">
        <label for="active-palette">当前色卡</label>
        <div class="card-choice">
          <span class="bead-samples" aria-hidden="true">
            <i v-for="color in samples.slice(0, compact ? 6 : 3)" :key="color.code" :style="{ backgroundColor: color.hex }" />
          </span>
          <select id="active-palette" v-model="selection" :title="current.name">
            <optgroup label="内置色卡"><option :value="0">{{ palettes[0].name }}</option></optgroup>
            <optgroup v-if="palettes.length > 1" label="自定义色卡">
              <option v-for="(card, i) in palettes.slice(1)" :key="i + 1" :value="i + 1">
                {{ card.name }}（{{ card.version }}）
              </option>
            </optgroup>
          </select>
        </div>
      </div>
      <slot />
    </div>
    <WorkbenchDialog ref="manager" title="管理色卡">
      <div class="palette-summary">
        <strong>{{ current.name }}</strong><span>共 {{ current.colors.length }} 色</span>
      </div>
      <div class="palette-meta">
        <span>{{ selectedIndex === 0 ? mardSource.label : '自定义色卡' }}</span>
        <span>版本 {{ current.version }}</span>
      </div>
      <div class="swatch-strip" aria-hidden="true">
        <i v-for="color in samples" :key="color.code" :style="{ backgroundColor: color.hex }" />
      </div>
      <p v-if="selectedIndex === 0" class="palette-source">
        <a :href="mardSource.url" target="_blank" rel="noopener noreferrer">数据来源</a>
        <a :href="mardLicenseUrl" target="_blank" rel="noopener">{{ mardSource.license }} 许可</a>
      </p>
      <h3>全部色号</h3>
      <ol :key="selectedIndex" class="swatch-list" :aria-label="current.name + '色号列表'">
        <li v-for="color in current.colors" :key="color.code">
          <i class="color-chip" :style="{ backgroundColor: color.hex }" aria-hidden="true"></i>
          <span class="color-identity">
            <strong>{{ color.code }}</strong><span v-if="color.name">{{ color.name }}</span>
          </span>
          <code>{{ color.hex }}</code>
        </li>
      </ol>
      <template #actions>
        <p v-if="error" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ error }}</p>
        <button type="button" class="replace-button" :disabled="reading" @click="store.importPalette">
          <WorkbenchIcon name="import" :size="15" />{{ reading ? '读取中…' : '导入色卡' }}
        </button>
        <button type="button" class="view-button" @click="manager?.close()">完成</button>
      </template>
    </WorkbenchDialog>
  </section>
</template>

<style scoped>
.palette-fields { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(92px, 1fr); gap: 12px; }
.card-choice { position: relative; display: flex; align-items: center; min-width: 0; }
.bead-samples { position: absolute; left: 10px; display: flex; align-items: center; pointer-events: none; }
.bead-samples i {
  display: block; width: 14px; height: 14px; border-radius: 50%; margin-right: -4px;
  border: 1px solid #36274622; box-shadow: 0 0 0 1px white;
}
.bead-samples i::before {
  content: ''; display: block; width: 4px; height: 4px; margin: 4px; border-radius: 50%;
  background: white; box-shadow: 0 0 0 1px #25223b14;
}
#active-palette { padding-left: 51px; }
.compact {
  display: flex; align-items: center; justify-content: center; width: fit-content; max-width: 100%;
  margin: 22px auto 0; gap: 14px; padding: 7px 18px; border-radius: 99px;
  background: linear-gradient(120deg, #ffffffab, #ffffff6e); border: 1px solid #ffffffba;
  font-size: 14px; box-shadow: var(--glass-shadow); -webkit-backdrop-filter: var(--frost); backdrop-filter: var(--frost);
}
.compact .section-head { order: 1; flex: none; }
.compact .palette-fields { display: block; min-width: 0; }
.compact .setting-field { display: flex; align-items: center; gap: 12px; }
.compact label { white-space: nowrap; }
.compact .card-choice { width: 212px; }
.compact #active-palette { padding-left: 85px; border-radius: 22px; background-color: #ffffff80; }
.palette-summary, .palette-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.palette-summary strong { font-size: 16px; }
.palette-summary span { flex: none; font-variant-numeric: tabular-nums; }
.palette-meta { color: var(--secondary); margin-top: 6px; }
.swatch-strip { margin-block: 12px; }
.palette-source { display: flex; gap: 16px; margin-bottom: 14px; font-size: 12px; }
.palette-source a { color: var(--accent); text-underline-offset: 3px; }
h3 { margin-bottom: 6px; font-size: 13px; }
.swatch-list { list-style: none; padding: 0; margin: 0; }
.swatch-list li {
  display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: center;
  gap: 10px; padding: 8px 4px; border-top: 1px solid #ecebf1;
}
.swatch-list code { font-size: 12px; color: var(--secondary); }
.error-note { width: 100%; max-height: 20dvh; overflow: auto; }
@media (max-width: 480px) {
  .compact { gap: 9px; padding: 5px 12px; font-size: 13px; }
  .compact .setting-field { gap: 7px; }
  .compact .bead-samples i:nth-child(n+4) { display: none; }
  .compact #active-palette { padding-left: 51px; }
}
@media (max-width: 360px) {
  .bead-samples { display: none; }
  #active-palette, .compact #active-palette { padding-left: 7px; }
  .palette-fields { gap: 6px; }
}
@media (max-height: 480px) { .compact { margin-top: 10px; padding-block: 4px; } }
</style>
