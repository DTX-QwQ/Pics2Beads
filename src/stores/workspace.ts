import { onScopeDispose, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { decodeImage, type SourceImage } from '../platform/browser'

export const useWorkspaceStore = defineStore('workspace', () => {
  const source = shallowRef<SourceImage | null>(null)
  const busy = ref(false)
  const error = ref('')
  let lastRequest = 0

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
    if (source.value) URL.revokeObjectURL(source.value.previewUrl)
  })

  return { source, busy, error, importFile }
})
