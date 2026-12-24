<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import WorkbenchIcon from './WorkbenchIcon.vue'

defineProps<{ title: string; wide?: boolean; locked?: boolean }>()
const emit = defineEmits<{ closed: [] }>()
const titleId = useId()
const dialog = ref<HTMLDialogElement>()
const visible = ref(false)
let opener: HTMLElement | null = null

async function open(event?: MouseEvent) {
  if (visible.value) return
  opener = (event?.currentTarget ?? document.activeElement) as HTMLElement | null
  visible.value = true
  await nextTick()
  dialog.value?.showModal()
}

function closed() {
  visible.value = false
  opener?.focus({ preventScroll: true })
  opener = null
  emit('closed')
}

// Chrome can send native undo to the last number field behind an open modal.
function guardHistory(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || !['z', 'y'].includes(event.key.toLowerCase())) return
  const target = event.target as HTMLElement
  if (!target.isContentEditable && !target.closest('input, textarea')) event.preventDefault()
}

defineExpose({ open, visible, close: () => dialog.value?.close() })
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="workbench-dialog" :class="{ wide }" :aria-labelledby="titleId"
      @close="closed" @keydown="guardHistory" @cancel="locked && $event.preventDefault()" @click.self="!locked && dialog?.close()">
      <template v-if="visible">
        <header>
          <h2 :id="titleId">{{ title }}</h2>
          <button type="button" class="icon-button" aria-label="关闭" autofocus :disabled="locked" @click="dialog?.close()">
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
  padding: 0; overflow: hidden;
}
.wide { width: min(590px, 100% - 24px); }
.workbench-dialog[open] { display: flex; flex-direction: column; }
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
