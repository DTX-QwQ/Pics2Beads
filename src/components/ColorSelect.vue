<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, watch, type CSSProperties } from 'vue'
import type { PaletteColor } from '../models/pattern'

type Option = PaletteColor & { index: number; count?: number }
const props = defineProps<{
  label: string
  options: readonly Option[]
  modelValue?: number
  showLabel?: boolean
  filterByUsage?: boolean
  placeholder?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [index: number]; preview: [index: number | null] }>()
const selected = computed(() => props.options.find(item => item.index === props.modelValue))
const usedOnly = ref(false)
const visibleOptions = computed(() => usedOnly.value ? props.options.filter(item => (item.count ?? 0) > 0) : props.options)
const trigger = ref<HTMLButtonElement>()
const popup = ref<HTMLDivElement>()
const filter = ref<HTMLInputElement>()
const list = ref<HTMLUListElement>()
const host = shallowRef<HTMLElement>()
const opened = ref(false)
const active = ref(0)
const listId = useId() + '-colors'
const placement = shallowRef<CSSProperties>({})
const numbers = new Intl.NumberFormat('zh-CN')
let prefix = ''
let typedAt = 0

function positionList() {
  if (!trigger.value) return
  const box = trigger.value.getBoundingClientRect()
  const { clientWidth, clientHeight } = document.documentElement
  if (box.bottom <= 0 || box.top >= clientHeight) { opened.value = false; return }
  const width = Math.min(Math.max(250, box.width), clientWidth - 16)
  const below = clientHeight - box.bottom - 12, above = box.top - 12
  const desired = Math.min(304, 12 + (props.filterByUsage ? 44 : 0) + Math.max(1, visibleOptions.value.length) * 44)
  const flip = below < desired && above > below
  placement.value = {
    transformOrigin: flip ? 'center bottom' : 'center top',
    left: Math.max(8, Math.min(box.left, clientWidth - width - 8)) + 'px',
    top: flip ? 'auto' : box.bottom + 4 + 'px',
    bottom: flip ? clientHeight - box.top + 4 + 'px' : 'auto',
    width: width + 'px', maxHeight: Math.max(44, Math.min(304, flip ? above : below)) + 'px',
  }
}

function revealActive() {
  const menu = list.value
  const row = menu?.children[active.value] as HTMLElement | undefined
  if (!row || !menu) return
  if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop
  else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) {
    menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight
  }
}

function openMenu() {
  if (!trigger.value || !props.options.length) return
  trigger.value.focus({ preventScroll: true })
  host.value = trigger.value.closest('dialog') ?? document.body
  active.value = Math.max(0, visibleOptions.value.findIndex(item => item.index === props.modelValue))
  prefix = ''
  opened.value = true
  positionList()
  void nextTick(() => {
    popup.value?.showPopover?.()
    revealActive()
  })
}

function toggleFilter() {
  const previous = visibleOptions.value[active.value]?.index
  usedOnly.value = !usedOnly.value
  active.value = Math.max(0, visibleOptions.value.findIndex(item => item.index === previous))
  emit('preview', null)
  prefix = ''
  positionList()
  void nextTick(revealActive)
}

function leaveMenu(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (next !== trigger.value && !popup.value?.contains(next)) opened.value = false
}

function filterKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' || event.key === 'Tab') {
    trigger.value?.focus({ preventScroll: true })
    if (event.key === 'Escape' || event.shiftKey) event.preventDefault()
    opened.value = false
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    trigger.value?.focus({ preventScroll: true })
    keydown(event)
  }
}

function choose(item: Option) {
  opened.value = false
  trigger.value?.focus({ preventScroll: true })
  emit('update:modelValue', item.index)
}

function previewOption(position: number) {
  active.value = position
  emit('preview', visibleOptions.value[position]?.index ?? null)
}

function keydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.isComposing) return
  const key = event.key
  if (key === 'Escape' || key === 'Tab') {
    if (key === 'Tab' && opened.value && !event.shiftKey && filter.value) {
      event.preventDefault()
      filter.value.focus({ preventScroll: true })
      return
    }
    if (opened.value && key === 'Escape') event.preventDefault()
    opened.value = false
    return
  }
  if (key === 'Enter' || key === ' ') {
    event.preventDefault()
    if (!opened.value) { openMenu(); previewOption(active.value) }
    else if (visibleOptions.value[active.value]) choose(visibleOptions.value[active.value])
    return
  }
  const last = visibleOptions.value.length - 1
  const wasOpen = opened.value
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
    event.preventDefault()
    if (!wasOpen) openMenu()
    if (last < 0) return
    if (key === 'Home') active.value = 0
    else if (key === 'End') active.value = last
    else if (wasOpen) active.value = Math.max(0, Math.min(last, active.value + (key === 'ArrowDown' ? 1 : -1)))
  } else if (key.length === 1 && !event.altKey) {
    event.preventDefault()
    if (!wasOpen) openMenu()
    const letter = key.toLocaleLowerCase()
    prefix = performance.now() - typedAt < 700 ? prefix + letter : letter
    typedAt = performance.now()
    const start = prefix.length === 1 && wasOpen ? active.value + 1 : active.value
    for (let i = 0; i <= last; i++) {
      const pos = (start + i) % visibleOptions.value.length
      const item = visibleOptions.value[pos]
      if ([item.code, item.name].some(text => text?.toLocaleLowerCase().startsWith(prefix))) {
        active.value = pos
        break
      }
    }
  } else return
  previewOption(active.value)
  void nextTick(revealActive)
}

watch(() => props.options, () => { opened.value = false })
watch(opened, (open, _, onCleanup) => {
  if (!open) return
  function outside(event: PointerEvent) {
    const path = event.composedPath()
    if (!path.includes(trigger.value!) && !path.includes(popup.value!)) opened.value = false
  }
  function reposition(event: Event) {
    if (event.target !== list.value) positionList()
  }
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('scroll', reposition, true)
  window.addEventListener('resize', reposition)
  onCleanup(() => {
    emit('preview', null)
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('scroll', reposition, true)
    window.removeEventListener('resize', reposition)
  })
}, { flush: 'sync' })
</script>

<template>
  <div class="color-select">
    <button ref="trigger" class="color-trigger" type="button" role="combobox" aria-haspopup="listbox"
      :aria-label="label" :aria-describedby="listId + '-value'" :aria-expanded="opened" :aria-controls="opened ? listId : undefined"
      :aria-activedescendant="opened && visibleOptions.length ? listId + '-' + active : undefined" :disabled="!options.length"
      @click="opened ? (opened = false) : openMenu()" @keydown.stop="keydown" @blur="leaveMenu">
      <i v-if="selected" class="color-chip" :style="{ backgroundColor: selected.hex }" aria-hidden="true"></i>
      <span v-if="showLabel" class="color-select-label">{{ label }}</span>
      <span :id="listId + '-value'" class="color-value">{{ selected ? selected.code : (placeholder ?? '选择色号') }}<span v-if="selected?.name"> · {{ selected.name }}</span></span>
      <i class="color-chevron" aria-hidden="true"></i>
    </button>
    <Teleport v-if="opened && host" :to="host">
      <div ref="popup" class="color-menu" popover="manual" :style="placement" @focusout="leaveMenu">
        <label v-if="filterByUsage" class="usage-filter" @mousedown.prevent>
          <input ref="filter" type="checkbox" :checked="usedOnly" :aria-controls="listId" @change="toggleFilter" @keydown.stop="filterKeydown">
          仅显示图纸已用色号
        </label>
        <ul :id="listId" ref="list" class="color-options" role="listbox" :aria-label="label" @mousedown.prevent>
          <li v-for="(item, i) in visibleOptions" :id="listId + '-' + i" :key="item.index" role="option"
            :aria-selected="modelValue === item.index" :class="{ active: active === i }" :title="[item.code, item.name, item.hex].filter(Boolean).join(' · ')"
            @pointerenter="$event.pointerType === 'mouse' && previewOption(i)"
            @pointermove="$event.pointerType === 'mouse' && previewOption(i)"
            @pointerleave="$event.pointerType === 'mouse' && $emit('preview', null)" @click="choose(item)">
            <i class="color-chip" :style="{ backgroundColor: item.hex }" aria-hidden="true"></i>
            <span class="color-identity"><strong>{{ item.code }}</strong><span v-if="item.name">{{ item.name }}</span></span>
            <span class="option-quantity">{{ item.count === undefined ? '' : numbers.format(item.count) + ' 颗' }}</span>
            <i class="option-check" aria-hidden="true"></i>
          </li>
        </ul>
        <p v-if="!visibleOptions.length" class="no-options" role="status">没有符合条件的色号</p>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.color-select { min-width: 0; }
.color-trigger {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px; padding: 5px 10px;
  background: var(--card); color: var(--ink); border: 1px solid var(--field-edge); border-radius: 12px;
  font-size: 13px; font-weight: 600; text-align: left;
}
.color-trigger:hover, .color-trigger[aria-expanded=true] { border-color: var(--accent); }
.color-trigger:disabled { cursor: default; opacity: .55; }
.color-trigger .color-chip { width: 19px; height: 19px; flex: none; }
.color-select-label { color: var(--secondary); font-size: 11px; font-weight: 500; white-space: nowrap; }
.color-value { min-width: 0; white-space: pre; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.color-chevron { width: 7px; height: 7px; flex: none; margin: -3px 2px 0 auto; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); transition: transform .36s var(--elastic); }
.color-trigger[aria-expanded=true] .color-chevron { transform: translateY(3px) rotate(225deg); }
.color-menu {
  position: fixed; inset: auto; z-index: 20; display: flex; flex-direction: column; margin: 0; padding: 5px; overflow: hidden;
  color: var(--ink); background: var(--floating-glass); border: 1px solid white; border-radius: 16px;
  -webkit-backdrop-filter: var(--frost); backdrop-filter: var(--frost);
  box-shadow: var(--glass-edge), 0 10px 30px #203f6836, 0 2px 4px #18325d12;
  animation: open-menu .32s var(--elastic);
}
@keyframes open-menu { from { opacity: .3; transform: scale(.92, .82); } }
.usage-filter { display: flex; flex: none; gap: 8px; align-items: center; min-height: 38px; padding: 0 8px; border-bottom: 1px solid var(--line); font-size: 13px; cursor: pointer; }
.usage-filter input { margin: 0; accent-color: var(--accent); width: 16px; height: 16px; }
.color-options { position: relative; list-style: none; margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; }
.no-options { padding: 10px 8px; color: var(--secondary); font-size: 13px; }
.color-options li {
  display: grid; grid-template-columns: 22px minmax(0,1fr) auto 12px; align-items: center; gap: 8px;
  padding: 7px 8px; min-height: 38px; border-radius: 7px; cursor: pointer;
}
.color-options .active { background: var(--tint); outline: 1px solid var(--field-edge); outline-offset: -1px; }
.option-quantity { color: var(--secondary); white-space: nowrap; font-size: 12px; font-variant-numeric: tabular-nums; }
[aria-selected=true] .option-check { width: 6px; height: 11px; justify-self: center; border: solid var(--accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }
@media (pointer: coarse) { .color-trigger, .color-options li, .usage-filter { min-height: 44px; } }
</style>
