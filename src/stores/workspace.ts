import { computed, onScopeDispose, ref, shallowReactive, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { defaultPitchMm, fitsMatrix, scaledGrid, type Grid, type SizeAnchor } from '../models/dimensions'
import { applyPatternEdit, materialDeltaText, planColorReplacement, planStroke, type EditorTool, type PatternEdit } from '../models/editing'
import { countMaterials, createPattern, defaultSettings, type ConversionSettings, type Pattern } from '../models/pattern'
import { decodeImage, type SourceImage } from '../platform/browser'
import { fullCrop, loadWork, saveCurrentWork, validCrop } from '../platform/currentWork'
import type { SavedWork } from '../platform/workFile'
import { ConversionClient } from '../workers/client'
import type { CropRegion } from '../workers/messages'
import { usePalettesStore } from './palettes'

interface Revision {
  source: SourceImage
  pattern: Pattern
  crop: CropRegion
  aspectLocked: boolean
  sizeAnchor: SizeAnchor
}

type Effect = 'off' | 'original' | 'rotSprite' | 'both'

function effect(original: boolean, sprite: boolean): Effect {
  if (original) return sprite ? 'both' : 'original'
  return sprite ? 'rotSprite' : 'off'
}

function lineSettings({ protectLines, edgeEnhancement, rotSpriteContour, rotSpritePoints }: ConversionSettings) {
  return { protectLines, edgeEnhancement, rotSpriteContour, rotSpritePoints }
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const source = shallowRef<SourceImage | null>(null)
  const busy = ref(false)
  const error = ref('')
  const storageError = ref('')
  const saving = ref(false)
  let lastRequest = 0
  let saveId = 0

  const palettes = usePalettesStore()
  const mode = ref(defaultSettings.mode)
  const mergeRadius = ref(defaultSettings.mergeRadius)
  // The synchronous input watcher must never see half of a menu selection.
  const lines = shallowRef(lineSettings(defaultSettings))
  const edgeEffect = computed<Effect>({
    get: () => effect(lines.value.edgeEnhancement, lines.value.rotSpriteContour),
    set: value => {
      lines.value = { ...lines.value, edgeEnhancement: value === 'original' || value === 'both',
        rotSpriteContour: value === 'rotSprite' || value === 'both' }
    },
  })
  const detailEffect = computed<Effect>({
    get: () => effect(mode.value === 'clusterOutline' && lines.value.protectLines, lines.value.rotSpritePoints),
    set: value => {
      lines.value = { ...lines.value, rotSpritePoints: value === 'rotSprite' || value === 'both',
        protectLines: mode.value === 'classic' ? lines.value.protectLines : value === 'original' || value === 'both' }
    },
  })
  const fixSpurs = ref(defaultSettings.fixSpurs)
  const maxColors = ref<number | 'all' | null>(defaultSettings.maxColors)
  const dither = ref(defaultSettings.dither)
  const cleanup = ref(defaultSettings.cleanup)
  const crop = shallowRef<CropRegion | null>(null)
  const gridSize = shallowRef<Grid | null>(null)
  const aspectLocked = ref(true)
  // Remember which dimension the user set for subsequent image replacements.
  let sizeAnchor: SizeAnchor = 'width'
  const pitchMm = ref(defaultPitchMm)
  const pitchEstimated = ref(false)
  const invalidSize = ref(false)
  const hasGenerated = ref(false)
  const converting = ref(false)
  const convertError = ref('')
  const current = shallowRef<Revision | null>(null)
  const candidate = shallowRef<Revision | null>(null)
  const edited = ref(false)
  const reviewNeeded = ref(false)
  const pattern = computed(() => current.value?.pattern ?? null)
  // The input may already refer to another crop or file awaiting confirmation.
  const patternOriginal = computed(() => {
    const revision = current.value
    return revision && { image: revision.source.image, crop: revision.crop }
  })
  const sourceName = computed(() => current.value?.source.file.name)
  const candidatePattern = computed(() => candidate.value?.pattern ?? null)
  const materials = computed(() => pattern.value ? countMaterials(pattern.value) : null)
  const pendingUpdate = computed(() => !!pattern.value && (converting.value || !!convertError.value
    || invalidSize.value || maxColors.value === null || reviewNeeded.value || !!candidate.value))
  const colorOptions = computed(() => {
    const used = new Map(materials.value?.materials.map(item => [item.index, item]))
    return pattern.value?.palette.colors.map((color, i) => used.get(i + 1) ?? { ...color, index: i + 1 }) ?? []
  })
  const tool = ref<EditorTool>('brush')
  const strokeMode = ref<'freehand' | 'lasso'>('freehand')
  const brushIndex = ref(1)
  const selectedMaterialIndex = ref<number | null>(null)
  const previewIndex = ref<number | null>(null)
  const highlightIndex = computed(() => previewIndex.value ?? selectedMaterialIndex.value)
  type HistoryEntry = { edit: PatternEdit; wasEdited: boolean }
  const past = shallowReactive<HistoryEntry[]>([])
  const future = shallowReactive<HistoryEntry[]>([])
  const canUndo = computed(() => past.length > 0)
  const canRedo = computed(() => future.length > 0)
  const editFeedback = ref('')
  const colorConflict = shallowRef<{
    base: Pattern; color: number; edit: PatternEdit; requiredColors: number
  } | null>(null)
  const inputs = computed(() => {
    const image = source.value
    const grid = gridSize.value
    const region = crop.value
    const limit = maxColors.value
    if (!image || !grid || !fitsMatrix(grid) || !region || limit === null) return null
    if (limit !== 'all' && (!Number.isSafeInteger(limit) || limit < 1)) return null
    const params: ConversionSettings = {
      mode: mode.value, mergeRadius: mergeRadius.value, ...lines.value,
      maxColors: limit, dither: dither.value, cleanup: cleanup.value,
      fixSpurs: fixSpurs.value,
    }
    return { source: image, palette: palettes.current, ...grid, crop: region, params }
  })

  const client = new ConversionClient()
  let taskId = 0
  let workVersion = 0
  let replacing = false
  let deferredConversion = false
  let strokeBase: Pattern | null = null

  // Both save destinations use the confirmed sheet, even while a different
  // source, crop or palette is being previewed.
  function snapshot(): SavedWork | null {
    const revision = current.value
    if (!revision) return null
    return {
      schemaVersion: 1, source: revision.source.file, pattern: revision.pattern, crop: revision.crop,
      aspectLocked: revision.aspectLocked, sizeAnchor: revision.sizeAnchor,
      pitchMm: pitchEstimated.value ? undefined : pitchMm.value,
      edited: edited.value,
    }
  }

  async function persist() {
    const work = snapshot()
    if (!work) return
    const id = ++saveId
    saving.value = true
    try {
      await saveCurrentWork(work, () => id === saveId)
      if (id === saveId) storageError.value = ''
    } catch {
      if (id === saveId) storageError.value = '自动保存失败，请点击「保存作品」另存本地副本。'
    } finally {
      if (id === saveId) saving.value = false
    }
  }

  function replaceCurrent(revision: Revision | null, modified: boolean) {
    if (revision) {
      const oldCard = pattern.value?.palette
      const nextCard = revision.pattern.palette
      const oldCode = oldCard?.id === nextCard.id ? oldCard.colors[brushIndex.value - 1]?.code : undefined
      const nextIndex = nextCard.colors.findIndex(color => color.code === oldCode)
      brushIndex.value = nextIndex < 0 ? (revision.pattern.matrix.find(index => index > 0) ?? 1) : nextIndex + 1
    } else brushIndex.value = 1
    const previous = current.value?.source
    current.value = revision
    selectedMaterialIndex.value = null
    previewIndex.value = null
    strokeBase = null
    past.length = future.length = 0
    editFeedback.value = ''
    colorConflict.value = null
    candidate.value = null
    reviewNeeded.value = false
    edited.value = modified
    if (previous && previous !== source.value) URL.revokeObjectURL(previous.previewUrl)
  }

  function accept(revision: Revision) {
    replaceCurrent(revision, false)
    void persist()
  }

  function acceptCandidate() {
    if (candidate.value && !invalidSize.value) accept(candidate.value)
  }

  function restoreInputs(revision: Revision | null) {
    const params = revision?.pattern.params ?? defaultSettings
    deferredConversion = false
    replacing = true
    try {
      mode.value = params.mode
      mergeRadius.value = params.mergeRadius
      lines.value = lineSettings(params)
      fixSpurs.value = params.fixSpurs
      maxColors.value = params.maxColors
      dither.value = params.dither
      cleanup.value = params.cleanup
      source.value = revision?.source ?? null
      crop.value = revision?.crop ?? null
      gridSize.value = revision ? { width: revision.pattern.width, height: revision.pattern.height } : null
      aspectLocked.value = revision?.aspectLocked ?? true
      sizeAnchor = revision?.sizeAnchor ?? 'width'
      if (revision) palettes.selectSnapshot(revision.pattern.palette)
    } finally {
      replacing = false
    }
  }

  function keepCurrent() {
    if (!current.value) return
    strokeBase = null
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

  async function exitWork() {
    // A late decode, conversion or autosave must not reopen an exited work.
    ++lastRequest
    ++taskId
    ++workVersion
    const id = ++saveId
    client.dispose()
    busy.value = saving.value = converting.value = hasGenerated.value = false
    error.value = storageError.value = convertError.value = ''
    const hadWork = !!current.value
    if (source.value && source.value !== current.value?.source) URL.revokeObjectURL(source.value.previewUrl)
    restoreInputs(null)
    replaceCurrent(null, false)
    invalidSize.value = pitchEstimated.value = false
    pitchMm.value = defaultPitchMm
    tool.value = 'brush'
    strokeMode.value = 'freehand'
    if (!hadWork) return
    try {
      await saveCurrentWork(null, () => id === saveId)
    } catch {
      if (id === saveId) storageError.value = '未能清除本机自动存档，刷新后可能会重新打开上次的作品。'
    }
  }

  function selectInk(index: number) {
    if (!pattern.value || !Number.isInteger(index) || index < 1 || index > pattern.value.palette.colors.length) return
    brushIndex.value = index
    tool.value = 'brush'
  }

  function beginStroke() {
    if (colorConflict.value) return null
    strokeBase = pattern.value
    return strokeBase
  }

  function releaseDeferredResult() {
    // A finger can turn out to be the start of a pinch or a no-op. Resume the pending conversion.
    if (candidate.value && !reviewNeeded.value && !colorConflict.value) accept(candidate.value)
  }

  function cancelStroke(base: Pattern) {
    if (strokeBase !== base) return
    strokeBase = null
    releaseDeferredResult()
  }

  function prepareEdit() {
    if (!current.value || colorConflict.value) return false
    strokeBase = null
    if (busy.value || converting.value || candidate.value || reviewNeeded.value || convertError.value || !inputs.value) keepCurrent()
    return true
  }

  function writeEdit(edit: PatternEdit, action: '编辑' | '撤销' | '重做', dirty: boolean) {
    const revision = current.value!
    const undoing = action === '撤销'
    const changed = applyPatternEdit(revision.pattern, edit, undoing)
    ++workVersion
    replacing = true
    try {
      maxColors.value = changed.params.maxColors
      current.value = { ...revision, pattern: changed }
      if (selectedMaterialIndex.value !== null && !materials.value?.materials.some(item => item.index === selectedMaterialIndex.value)) {
        selectedMaterialIndex.value = null
      }
      edited.value = dirty
      editFeedback.value = action + ' · ' + (materialDeltaText(changed, edit, undoing) || edit.cells.length + ' 格')
    } finally {
      replacing = false
    }
    void persist()
  }

  function commitEdit(edit: PatternEdit) {
    if (!edit.cells.length || !prepareEdit()) return false
    past.push({ edit, wasEdited: edited.value })
    future.length = 0
    writeEdit(edit, '编辑', true)
    return true
  }

  function replaceMaterial(base: Pattern, from: number, to: number) {
    const used = materials.value?.materials
    if (base !== pattern.value || from === to || colorConflict.value || !used?.some(item => item.index === from)
      || !Number.isInteger(to) || to < 0 || to > base.palette.colors.length) return 'unavailable'
    if (!commitEdit(planColorReplacement(base, from, to))) return 'unavailable'
    if (to > 0) {
      selectInk(to)
      selectedMaterialIndex.value = to
    }
    return 'applied'
  }

  function finishStroke(base: Pattern, positions: ReadonlySet<number>, color: number) {
    if (base !== strokeBase || base !== pattern.value || colorConflict.value) return
    const { edit, requiredColors } = planStroke(base, positions, color)
    if (!edit.cells.length) { cancelStroke(base); return }
    strokeBase = null
    const limit = base.params.maxColors
    if (limit !== 'all' && requiredColors > limit && color > 0
        && !materials.value?.materials.some(item => item.index === color)) {
      colorConflict.value = { base, color, edit, requiredColors }
    } else commitEdit(edit)
  }

  function resolveColorConflict(action: 'cancel' | 'raise' | 'replace', replaceIndex?: number) {
    const conflict = colorConflict.value
    colorConflict.value = null
    if (!conflict || conflict.base !== pattern.value) return
    if (action === 'cancel') { releaseDeferredResult(); return }
    if (action === 'raise') {
      commitEdit({ ...conflict.edit, afterLimit: conflict.requiredColors })
    } else if (replaceIndex !== undefined && materials.value?.materials.some(item => item.index === replaceIndex)) {
      commitEdit(planColorReplacement(conflict.base, replaceIndex, conflict.color, conflict.edit))
    }
  }

  function undo() {
    if (!past.length || !prepareEdit()) return
    const entry = past.pop()!
    future.push(entry)
    writeEdit(entry.edit, '撤销', entry.wasEdited)
  }

  function redo() {
    if (!future.length || !prepareEdit()) return
    const entry = future.pop()!
    past.push(entry)
    writeEdit(entry.edit, '重做', true)
  }

  function applyEditedMatrix(matrix: ArrayLike<number>) {
    const base = pattern.value
    if (!base) return
    const changed = createPattern({ ...base, matrix })
    const edit: PatternEdit = { cells: [], beforeLimit: base.params.maxColors, afterLimit: base.params.maxColors }
    changed.matrix.forEach((after, position) => {
      const before = base.matrix[position]
      if (before !== after) edit.cells.push({ position, before, after })
    })
    commitEdit(edit)
  }

  async function requestConversion() {
    const id = ++taskId
    const input = inputs.value
    candidate.value = null
    reviewNeeded.value = edited.value && current.value !== null
    colorConflict.value = null
    convertError.value = ''
    deferredConversion = invalidSize.value && hasGenerated.value && input !== null
    converting.value = hasGenerated.value && input !== null && !invalidSize.value
    if (!converting.value || !input) return

    const { params, ...base } = input
    const job = { ...base, ...params, taskId: id, workVersion }
    try {
      const result = await client.convert(job)
      if (result.taskId !== taskId || result.workVersion !== workVersion || input !== inputs.value) return
      const converted = createPattern({
        width: job.width, height: job.height, palette: job.palette, matrix: result.matrix,
        params, sourceClusterCount: result.sourceClusterCount,
      })
      const revision = { source: job.source, pattern: converted, crop: job.crop, aspectLocked: aspectLocked.value, sizeAnchor }
      if (reviewNeeded.value || strokeBase || colorConflict.value) candidate.value = revision
      else accept(revision)
    } catch (cause) {
      if (id === taskId) {
        if (!current.value) hasGenerated.value = false
        convertError.value = cause instanceof Error ? cause.message : '未能生成图纸，请重试。'
      }
    } finally {
      if (id === taskId) converting.value = false
    }
  }

  watch(inputs, () => {
    if (replacing) return
    workVersion++
    void requestConversion()
  }, { flush: 'sync' })

  // Defer actual conversion changes while a field is incomplete. Correcting only
  // the pitch must never trigger a fresh matrix or replace a hand-edited sheet.
  watch(invalidSize, invalid => {
    if (invalid && converting.value) {
      ++taskId
      converting.value = false
      deferredConversion = true
    } else if (!invalid && deferredConversion) {
      void requestConversion()
    }
  }, { flush: 'sync' })

  function setGrid(anchor: SizeAnchor, value: number) {
    if (!source.value || !crop.value || !gridSize.value || !Number.isSafeInteger(value) || value <= 0) return
    sizeAnchor = anchor
    if (anchor === 'longEdge') aspectLocked.value = true
    gridSize.value = aspectLocked.value ? scaledGrid(crop.value, anchor, value) : { ...gridSize.value, [anchor]: value }
  }

  function setCrop(region: CropRegion) {
    if (!source.value || !gridSize.value || !validCrop(region, source.value)) return false
    replacing = true
    crop.value = region
    if (aspectLocked.value) {
      setGrid('longEdge', Math.max(gridSize.value.width, gridSize.value.height))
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

  async function generate() {
    if (!inputs.value || invalidSize.value || busy.value || converting.value || palettes.reading) return
    hasGenerated.value = true
    await requestConversion()
  }

  async function restore(file?: File) {
    const request = ++lastRequest
    const palette = palettes.current
    if (file) {
      busy.value = true
      error.value = ''
    }
    try {
      const saved = await loadWork(file)
      if (!saved) return
      if (request !== lastRequest || palettes.current !== palette || (!file && source.value)) {
        URL.revokeObjectURL(saved.source.previewUrl)
        return
      }

      // Invalidate pending conversions only after the entire work has passed validation.
      ++taskId
      ++workVersion
      converting.value = false
      convertError.value = ''
      storageError.value = ''
      const previous = source.value
      const { edited: modified, pitchMm: pitch, pitchEstimated: estimated, ...revision } = saved
      restoreInputs(revision)
      pitchMm.value = pitch
      pitchEstimated.value = estimated
      if (previous && previous !== current.value?.source) URL.revokeObjectURL(previous.previewUrl)
      replaceCurrent(revision, modified)
      hasGenerated.value = true
      if (file) void persist()
    } catch (cause) {
      if (request !== lastRequest) return
      if (file) throw cause
      if (!source.value) storageError.value = '未能恢复上次的本地作品，请打开作品文件或重新导入原图。'
    } finally {
      if (file && request === lastRequest) busy.value = false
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
      const grid = gridSize.value
      if (!grid) gridSize.value = scaledGrid(region, 'width', 65)
      else if (aspectLocked.value) {
        setGrid(sizeAnchor, sizeAnchor === 'longEdge' ? Math.max(grid.width, grid.height) : grid[sizeAnchor])
      }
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
    source, busy, error, storageError, saving, importFile, restore, exitWork, snapshot, mode, mergeRadius, edgeEffect, detailEffect, maxColors,
    dither, cleanup, fixSpurs, gridSize, setGrid, aspectLocked, lockAspect, crop, setCrop, pitchMm, pitchEstimated, setPitch,
    pattern, patternOriginal, materials, hasGenerated, converting, convertError, generate, sourceName, invalidSize, pendingUpdate,
    candidatePattern, edited, reviewNeeded, keepCurrent, acceptCandidate, applyEditedMatrix,
    tool, strokeMode, brushIndex, selectInk, beginStroke, cancelStroke, finishStroke, canUndo, canRedo, undo, redo, editFeedback,
    colorOptions, selectedMaterialIndex, previewIndex, highlightIndex, replaceMaterial, colorConflict, resolveColorConflict,
  }
})
