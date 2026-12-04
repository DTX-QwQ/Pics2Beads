import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { defaultPitchMm, scaledGrid, type Grid } from '../models/dimensions'
import { countMaterials, createPattern, defaultSettings, type ConversionSettings, type Pattern } from '../models/pattern'
import { decodeImage, type SourceImage } from '../platform/browser'
import { fullCrop, loadCurrentWork, saveCurrentWork, validCrop } from '../platform/currentWork'
import { ConversionClient } from '../workers/client'
import type { CropRegion } from '../workers/messages'
import { usePalettesStore } from './palettes'

interface Revision {
  source: SourceImage
  pattern: Pattern
  crop: CropRegion
  aspectLocked: boolean
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const source = shallowRef<SourceImage | null>(null)
  const busy = ref(false)
  const error = ref('')
  const storageError = ref('')
  let lastRequest = 0
  let saveId = 0

  const palettes = usePalettesStore()
  const mode = ref(defaultSettings.mode)
  const mergeRadius = ref(defaultSettings.mergeRadius)
  const protectLines = ref(defaultSettings.protectLines)
  const edgeEnhancement = ref(defaultSettings.edgeEnhancement)
  const fixSpurs = ref(defaultSettings.fixSpurs)
  const maxColors = ref<number | 'all' | null>(defaultSettings.maxColors)
  const dither = ref(defaultSettings.dither)
  const cleanup = ref(defaultSettings.cleanup)
  const crop = shallowRef<CropRegion | null>(null)
  const gridSize = shallowRef<Grid | null>(null)
  const aspectLocked = ref(true)
  const pitchMm = ref(defaultPitchMm)
  const pitchEstimated = ref(false)
  const hasGenerated = ref(false)
  const converting = ref(false)
  const convertError = ref('')
  const current = shallowRef<Revision | null>(null)
  const candidate = shallowRef<Revision | null>(null)
  const edited = ref(false)
  const reviewNeeded = ref(false)
  const pattern = computed(() => current.value?.pattern ?? null)
  const sourceName = computed(() => current.value?.source.file.name)
  const candidatePattern = computed(() => candidate.value?.pattern ?? null)
  const materials = computed(() => pattern.value ? countMaterials(pattern.value) : null)
  const inputs = computed(() => {
    const image = source.value
    const grid = gridSize.value
    const region = crop.value
    const limit = maxColors.value
    if (!image || !grid || !region || limit === null) return null
    if (limit !== 'all' && (!Number.isSafeInteger(limit) || limit < 1)) return null
    const params: ConversionSettings = {
      mode: mode.value, mergeRadius: mergeRadius.value, protectLines: protectLines.value,
      edgeEnhancement: edgeEnhancement.value, maxColors: limit, dither: dither.value, cleanup: cleanup.value,
      fixSpurs: fixSpurs.value,
    }
    return { source: image, palette: palettes.current, ...grid, crop: region, params }
  })

  const client = new ConversionClient()
  let taskId = 0
  let workVersion = 0
  let replacing = false

  async function persist() {
    const id = ++saveId
    const revision = current.value
    if (!revision) return
    try {
      await saveCurrentWork({
        schemaVersion: 1, source: revision.source.file, pattern: revision.pattern, crop: revision.crop,
        aspectLocked: revision.aspectLocked, pitchMm: pitchEstimated.value ? undefined : pitchMm.value,
        edited: edited.value,
      })
      if (id === saveId) storageError.value = ''
    } catch {
      if (id === saveId) storageError.value = '当前作品未能保存到此浏览器，可先导出图纸。'
    }
  }

  function accept(revision: Revision) {
    const previous = current.value?.source
    current.value = revision
    candidate.value = null
    reviewNeeded.value = false
    edited.value = false
    if (previous && previous !== source.value) URL.revokeObjectURL(previous.previewUrl)
    void persist()
  }

  function acceptCandidate() {
    if (candidate.value) accept(candidate.value)
  }

  function restoreInputs(revision: Revision) {
    const { params, width, height } = revision.pattern
    replacing = true
    try {
      mode.value = params.mode
      mergeRadius.value = params.mergeRadius
      protectLines.value = params.protectLines
      edgeEnhancement.value = params.edgeEnhancement
      fixSpurs.value = params.fixSpurs
      maxColors.value = params.maxColors
      dither.value = params.dither
      cleanup.value = params.cleanup
      source.value = revision.source
      crop.value = revision.crop
      gridSize.value = { width, height }
      aspectLocked.value = revision.aspectLocked
      palettes.selectSnapshot(revision.pattern.palette)
    } finally {
      replacing = false
    }
  }

  function keepCurrent() {
    if (!current.value) return
    ++taskId
    ++workVersion
    ++lastRequest
    busy.value = false
    converting.value = false
    convertError.value = ''
    reviewNeeded.value = false
    candidate.value = null
    const previous = source.value
    restoreInputs(current.value)
    if (previous && previous !== source.value) URL.revokeObjectURL(previous.previewUrl)
  }

  function applyEditedMatrix(matrix: ArrayLike<number>) {
    if (!current.value) return
    const changed = createPattern({ ...current.value.pattern, matrix })
    keepCurrent()
    current.value = { ...current.value, pattern: changed }
    edited.value = true
    void persist()
  }

  async function requestConversion() {
    const id = ++taskId
    const input = inputs.value
    candidate.value = null
    reviewNeeded.value = edited.value && current.value !== null
    if (!edited.value) current.value = null
    convertError.value = ''
    converting.value = hasGenerated.value && input !== null
    if (!hasGenerated.value || !input) return

    const { params, ...base } = input
    const job = { ...base, ...params, taskId: id, workVersion }
    try {
      const result = await client.convert(job)
      if (result.taskId !== taskId || result.workVersion !== workVersion || input !== inputs.value) return
      const converted = createPattern({
        width: job.width, height: job.height, palette: job.palette, matrix: result.matrix,
        params, sourceClusterCount: result.sourceClusterCount,
      })
      const revision = { source: job.source, pattern: converted, crop: job.crop, aspectLocked: aspectLocked.value }
      if (reviewNeeded.value) candidate.value = revision
      else accept(revision)
    } catch (cause) {
      if (id === taskId) convertError.value = cause instanceof Error ? cause.message : '未能生成图纸，请重试。'
    } finally {
      if (id === taskId) converting.value = false
    }
  }

  watch(inputs, () => {
    if (replacing) return
    workVersion++
    void requestConversion()
  }, { flush: 'sync' })

  function setGrid(axis: keyof Grid, value: number) {
    if (!source.value || !crop.value || !gridSize.value || !Number.isSafeInteger(value) || value <= 0) return
    gridSize.value = aspectLocked.value ? scaledGrid(crop.value, axis, value) : { ...gridSize.value, [axis]: value }
  }

  function setCrop(region: CropRegion) {
    if (!source.value || !gridSize.value || !validCrop(region, source.value)) return false
    replacing = true
    crop.value = region
    if (aspectLocked.value) {
      const axis = region.width >= region.height ? 'width' : 'height'
      gridSize.value = scaledGrid(region, axis, Math.max(gridSize.value.width, gridSize.value.height))
    }
    replacing = false
    workVersion++
    void requestConversion()
    return true
  }

  function lockAspect(locked: boolean) {
    aspectLocked.value = locked
    if (locked && gridSize.value) setGrid('width', gridSize.value.width)
    else if (candidate.value) candidate.value = { ...candidate.value, aspectLocked: locked }
    else if (current.value && !reviewNeeded.value) {
      current.value = { ...current.value, aspectLocked: locked }
      void persist()
    }
  }

  function setPitch(value: number) {
    if (!Number.isFinite(value) || value <= 0) return
    pitchMm.value = value
    pitchEstimated.value = false
    void persist()
  }

  function generate() {
    if (!inputs.value) return
    hasGenerated.value = true
    void requestConversion()
  }

  async function restore() {
    const request = lastRequest
    const palette = palettes.current
    try {
      const saved = await loadCurrentWork()
      if (!saved) return
      if (request !== lastRequest || source.value || palettes.current !== palette) {
        URL.revokeObjectURL(saved.source.previewUrl)
        return
      }
      restoreInputs(saved)
      pitchMm.value = saved.pitchMm
      pitchEstimated.value = saved.pitchEstimated
      current.value = saved
      edited.value = saved.edited
      hasGenerated.value = true
    } catch {
      if (request === lastRequest && !source.value) storageError.value = '未能恢复上次的本地作品，可重新导入原图。'
    }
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
      const region = fullCrop(next)
      replacing = true
      source.value = next
      crop.value = region
      aspectLocked.value = true
      gridSize.value = scaledGrid(region, 'width', 65)
      storageError.value = ''
      replacing = false
      workVersion++
      void requestConversion()
      if (previous && previous !== current.value?.source) URL.revokeObjectURL(previous.previewUrl)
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
    if (current.value && current.value.source !== source.value) URL.revokeObjectURL(current.value.source.previewUrl)
  })

  return {
    source, busy, error, storageError, importFile, restore, mode, mergeRadius, protectLines, edgeEnhancement, maxColors,
    dither, cleanup, fixSpurs, gridSize, setGrid, aspectLocked, lockAspect, crop, setCrop, pitchMm, pitchEstimated, setPitch,
    pattern, materials, hasGenerated, converting, convertError, generate, sourceName,
    candidatePattern, edited, reviewNeeded, keepCurrent, acceptCandidate, applyEditedMatrix,
  }
})
