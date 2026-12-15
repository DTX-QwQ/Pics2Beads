import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import mard from '../data/mard-221.json'
import { parsePaletteJson, validatePalette, type Palette } from '../models/pattern'
import { pickPaletteFile } from '../platform/files'

export const mardSource = mard.source
const builtInPalette = validatePalette(mard)

export const usePalettesStore = defineStore('palettes', () => {
  const palettes = shallowRef<Palette[]>([builtInPalette])
  const selectedIndex = ref(0)
  const current = computed(() => palettes.value[selectedIndex.value])
  const error = ref('')
  const reading = ref(false)
  let latestAction = 0

  function select(index: number) {
    if (!palettes.value[index]) return
    latestAction++
    selectedIndex.value = index
    error.value = ''
    reading.value = false
  }

  function selectSnapshot(palette: Palette) {
    const existing = palettes.value.findIndex(card => JSON.stringify(card) === JSON.stringify(palette))
    if (existing >= 0) return select(existing)
    palettes.value = [...palettes.value, palette]
    select(palettes.value.length - 1)
  }

  async function importPalette() {
    const action = ++latestAction
    reading.value = false
    let file: File | null = null
    try {
      file = await pickPaletteFile()
      if (!file || action !== latestAction) return
      error.value = ''
      reading.value = true
      const text = await file.text()
      if (action !== latestAction) return
      const palette = parsePaletteJson(text)

      // A custom card may use the built-in id. Keep both independently selectable.
      const existing = palettes.value.findIndex((card, i) =>
        i > 0 && card.id === palette.id && card.version === palette.version)
      const cards = palettes.value.slice()
      const index = existing < 0 ? cards.length : existing
      cards[index] = palette
      palettes.value = cards
      selectedIndex.value = index
    } catch (cause) {
      if (action !== latestAction) return
      if (!file) error.value = cause instanceof Error ? cause.message : '未能打开文件选择窗口，请重试。'
      else if (cause instanceof Error && !(cause instanceof DOMException)) {
        error.value = `「${file.name}」：${cause.message}`
      } else {
        error.value = `未能读取「${file.name}」，请重新选择文件。`
      }
    } finally {
      if (action === latestAction) reading.value = false
    }
  }

  onScopeDispose(() => { latestAction++ })
  return { palettes, selectedIndex, current, error, reading, select, importPalette, selectSnapshot }
})
