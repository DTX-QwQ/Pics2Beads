import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { countMaterials, createPattern, type Pattern } from '../models/pattern'
import { decodeImage, type SourceImage } from '../platform/browser'
import { ConversionClient } from '../workers/client'
import { usePalettesStore } from './palettes'

export const useWorkspaceStore = defineStore('workspace', () => {
  const source = shallowRef<SourceImage | null>(null)
  const busy = ref(false)
  const error = ref('')
  let lastRequest = 0

  const palettes = usePalettesStore()
  const maxColors = ref<number | 'all' | null>(32)
  const dither = ref(false)
  const cleanup = ref(false)
  const hasGenerated = ref(false)
  const converting = ref(false)
  const convertError = ref('')
  const pattern = shallowRef<Pattern | null>(null)
  const materials = computed(() => pattern.value ? countMaterials(pattern.value) : null)
  const gridSize = computed(() => {
    if (!source.value) return null
    const { width, height } = source.value
    const longEdge = Math.max(width, height)
    return {
      width: Math.max(1, Math.round(width * 52 / longEdge)),
      height: Math.max(1, Math.round(height * 52 / longEdge)),
    }
  })
  const inputs = computed(() => {
    const image = source.value
    const grid = gridSize.value
    const limit = maxColors.value
    if (!image || !grid || limit === null) return null
    if (limit !== 'all' && (!Number.isSafeInteger(limit) || limit < 1)) return null
    return {
      source: image, palette: palettes.current, ...grid,
      maxColors: limit, dither: dither.value, cleanup: cleanup.value,
    }
  })

  const client = new ConversionClient()
  let taskId = 0
  let workVersion = 0

  async function requestConversion() {
    const id = ++taskId
    const input = inputs.value
    pattern.value = null
    convertError.value = ''
    converting.value = hasGenerated.value && input !== null
    if (!hasGenerated.value || !input) return

    const job = { ...input, taskId: id, workVersion }
    try {
      const result = await client.convert(job)
      if (result.taskId !== taskId || result.workVersion !== workVersion || input !== inputs.value) return
      pattern.value = createPattern({
        width: job.width, height: job.height, palette: job.palette, matrix: result.matrix,
      })
    } catch (cause) {
      if (id === taskId) convertError.value = cause instanceof Error ? cause.message : '未能生成图纸，请重试。'
    } finally {
      if (id === taskId) converting.value = false
    }
  }

  watch(inputs, () => {
    workVersion++
    void requestConversion()
  }, { flush: 'sync' })

  function generate() {
    if (!inputs.value) return
    hasGenerated.value = true
    void requestConversion()
  }

  async function importFile(file: File): Promise<void> {
    const request = ++lastRequest
    busy.value = true
    error.value = ''

    try {
      const next = await decodeImage(file)
      if (request !== lastRequest) {
        URL.revokeObjectURL(next.previewUrl)
        return
      }

      const previous = source.value
      source.value = next
      if (previous) URL.revokeObjectURL(previous.previewUrl)
    } catch (cause) {
      if (request === lastRequest) {
        error.value = cause instanceof Error ? cause.message : '未能读取图片，请重新选择文件。'
      }
    } finally {
      if (request === lastRequest) busy.value = false
    }
  }

  onScopeDispose(() => {
    lastRequest++
    taskId++
    converting.value = false
    client.dispose()
    if (source.value) URL.revokeObjectURL(source.value.previewUrl)
  })

  return {
    source, busy, error, importFile, maxColors, dither, cleanup, gridSize,
    pattern, materials, hasGenerated, converting, convertError, generate,
  }
})
