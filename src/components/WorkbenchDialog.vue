<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

defineProps<{ title: string; wide?: boolean }>()
const titleId = useId()
const dialog = ref<HTMLDialogElement>()
const visible = ref(false)
let opener: HTMLElement | null = null

async function open(event: MouseEvent) {
  opener = event.currentTarget as HTMLElement
  visible.value = true
  await nextTick()
  dialog.value?.showModal()
}

function closed() {
  visible.value = false
  opener?.focus({ preventScroll: true })
  opener = null
}

defineExpose({ open, close: () => dialog.value?.close() })
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="workbench-dialog" :class="{ wide }" :aria-labelledby="titleId"
      @close="closed" @click.self="dialog?.close()">
      <template v-if="visible">
        <header>
          <h2 :id="titleId">{{ title }}</h2>
          <button type="button" class="icon-button" aria-label="关闭" autofocus @click="dialog?.close()">
            <WorkbenchIcon name="close" />
          </button>
        </header>
        <div class="dialog-content" tabindex="0"><slot /></div>
        <footer v-if="$slots.actions"><slot name="actions" /></footer>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.workbench-dialog {
  width: min(440px, 100% - 24px); max-width: none; max-height: calc(100dvh - 24px);
  padding: 0; color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius);
  box-shadow: 0 18px 70px #1d173738; overflow: hidden;
}
.wide { width: min(590px, 100% - 24px); }
.workbench-dialog[open] { display: flex; flex-direction: column; animation: open .2s var(--spring); }
@keyframes open { from { transform: scale(.975) translateY(8px); } }
.workbench-dialog::backdrop { background: #27213e54; }
header, footer {
  display: flex; align-items: center; justify-content: space-between; flex: none;
  gap: 8px; padding: 10px 16px; border-bottom: 1px solid var(--line);
}
footer { justify-content: flex-end; flex-wrap: wrap; padding: 12px 16px; border: none; border-top: 1px solid var(--line); }
.dialog-content {
  min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 16px; outline-offset: -3px;
  font-size: 13px; line-height: 1.6; overflow-wrap: anywhere;
}
</style>
