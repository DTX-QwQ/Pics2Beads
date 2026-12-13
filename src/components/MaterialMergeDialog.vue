<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Material } from '../models/pattern'

const props = defineProps<{ panel: HTMLElement; from: Material; to: Material | null }>()
const action = computed(() => props.to === null ? '删除' : props.to.count ? '合并' : '替换')
defineEmits<{ cancel: []; confirm: [] }>()
const dialog = ref<HTMLDialogElement>()
const numbers = new Intl.NumberFormat('zh-CN')
let observer: ResizeObserver

// Native modal focus and Escape handling, with the overlay aligned to the materials panel.
function align() {
  if (!dialog.value) return
  const { top, left, width, height } = props.panel.getBoundingClientRect()
  Object.assign(dialog.value.style, { top: top + 'px', left: left + 'px', width: width + 'px', height: height + 'px' })
}

onMounted(() => {
  const bounds = props.panel.getBoundingClientRect()
  if (bounds.top < 0 || bounds.bottom > document.documentElement.clientHeight) {
    props.panel.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
  align()
  dialog.value!.showModal()
  observer = new ResizeObserver(align)
  observer.observe(props.panel)
  if (props.panel.parentElement) observer.observe(props.panel.parentElement)
  window.addEventListener('scroll', align, true)
  window.addEventListener('resize', align)
})
onBeforeUnmount(() => {
  observer.disconnect()
  window.removeEventListener('scroll', align, true)
  window.removeEventListener('resize', align)
  dialog.value?.close()
})
</script>

<template>
  <dialog ref="dialog" class="material-merge" role="alertdialog" aria-labelledby="merge-title" aria-describedby="merge-result"
    @cancel.prevent="$emit('cancel')">
    <div class="merge-card">
      <h2 id="merge-title">{{ action }}{{ to?.count ? '这两个色号' : '这个色号' }}？</h2>
      <p class="merge-counts">
        <span><i class="inline-chip" :style="{ backgroundColor: from.hex }" aria-hidden="true"></i><b>{{ from.code }}</b> {{ numbers.format(from.count) }} 颗</span>
        <template v-if="to">
          <span aria-hidden="true">{{ to.count ? '＋' : '→' }}</span>
          <span><i class="inline-chip" :style="{ backgroundColor: to.hex }" aria-hidden="true"></i><b>{{ to.code }}</b><template v-if="to.count"> {{ numbers.format(to.count) }} 颗</template></span>
        </template>
      </p>
      <p v-if="!to" id="merge-result">图中使用 <strong>{{ from.code }}</strong> 的 {{ numbers.format(from.count) }} 格将全部留空。</p>
      <p v-else-if="to.count" id="merge-result">合并后 <strong>{{ to.code }}</strong> 共 {{ numbers.format(from.count + to.count) }} 颗。</p>
      <p v-else id="merge-result">将图中 {{ numbers.format(from.count) }} 颗 <strong>{{ from.code }}</strong> 全部换成 <strong>{{ to.code }}</strong>。</p>
      <div class="merge-actions">
        <button type="button" class="view-button" autofocus @click="$emit('cancel')">取消</button>
        <button type="button" class="primary-button action-button" @click="$emit('confirm')">确认{{ action }}</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.material-merge {
  position: fixed; inset: auto; max-width: none; max-height: none; margin: 0; padding: 8px; border: 0;
  border-radius: var(--radius); color: var(--ink); background: #d5eaff85; backdrop-filter: blur(9px);
}
.material-merge[open] { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; }
.material-merge::backdrop { background: transparent; }
.merge-card {
  width: min(100%, 320px); max-height: 100%; max-height: min(100%, calc(100dvh - 16px));
  overflow: auto; overscroll-behavior: contain; padding: 15px 18px;
  background: var(--floating-glass); border: 1px solid white; border-radius: 19px; box-shadow: var(--glass-shadow);
  overflow-wrap: anywhere; font-size: 13px; font-variant-numeric: tabular-nums;
}
.merge-counts { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 8px 0 4px; color: var(--secondary); }
.merge-counts > span { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.merge-counts .inline-chip { flex: none; }
.merge-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.merge-actions button { min-height: 36px; padding: 6px 14px; font-size: 13px; }
@media (pointer: coarse) { .merge-actions button { min-height: 44px; } }
</style>
