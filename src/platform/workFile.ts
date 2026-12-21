import { createPattern, type Pattern } from '../models/pattern'
import { defaultPitchMm, type SizeAnchor } from '../models/dimensions'
import type { CropRegion } from '../workers/messages'
import { saveFile } from './files'

/** IndexedDB stores the File directly. Only portable copies need Base64. */
export interface SavedWork {
  schemaVersion: 1
  source: File
  pattern: Pattern
  crop?: CropRegion
  pitchMm?: number
  aspectLocked?: boolean
  sizeAnchor?: SizeAnchor
  edited?: boolean
}

function embeddedImage(value: unknown): File {
  if (!value || typeof value !== 'object' ||
      !('name' in value) || typeof value.name !== 'string' || !value.name.trim() ||
      !('type' in value) || typeof value.type !== 'string' ||
      !('base64' in value) || typeof value.base64 !== 'string' || !value.base64) {
    throw new Error('作品缺少完整的原图信息。')
  }
  // Treat the payload only as bytes. Never resolve a path or URL from a work file.
  let binary: string
  try {
    binary = atob(value.base64)
  } catch {
    throw new Error('作品中的原图编码已损坏。')
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], value.name, { type: value.type })
}

export function parseSavedWork(value: unknown) {
  const record = value as Partial<Omit<SavedWork, 'source'>> & { source?: unknown } | null
  if (record?.schemaVersion !== 1) throw new Error('作品版本不受支持，请选择兼容的作品文件。')
  if (!Array.isArray(record.pattern?.matrix)) throw new Error('作品缺少有效的图纸矩阵。')
  const pattern = createPattern(record.pattern)
  const pitchMm = record.pitchMm === undefined ? defaultPitchMm : record.pitchMm
  if (!Number.isFinite(pitchMm) || pitchMm <= 0) throw new Error('作品格距无效。')
  if (record.aspectLocked !== undefined && typeof record.aspectLocked !== 'boolean') throw new Error('作品比例锁定设置无效。')
  if (record.sizeAnchor !== undefined && !['width', 'height', 'longEdge'].includes(record.sizeAnchor)) {
    throw new Error('作品尺寸依据无效。')
  }
  if (record.edited !== undefined && typeof record.edited !== 'boolean') throw new Error('作品编辑标记无效。')
  const file = record.source instanceof File ? record.source : embeddedImage(record.source)
  if (!file.size) throw new Error('作品中的原图为空。')
  return {
    file, pattern, crop: record.crop, pitchMm, pitchEstimated: record.pitchMm === undefined,
    aspectLocked: record.aspectLocked ?? true, sizeAnchor: record.sizeAnchor ?? 'width', edited: record.edited ?? false,
  }
}

export async function readWorkFile(file: File) {
  const text = await file.text()
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('作品文件的 JSON 格式有误，请检查文件是否完整。')
  }
  return parseSavedWork(value)
}

export async function saveWorkFile(work: SavedWork) {
  const { source, ...fields } = work
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result as string
      resolve(url.slice(url.lastIndexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(source)
  })
  const json = JSON.stringify({ ...fields, source: { name: source.name, type: source.type, base64 } })
  const stem = source.name.replace(/\.[^.]+$/, '') || '拼豆作品'
  return saveFile(new Blob([json], { type: 'application/json' }), `${stem}.pics2beads.json`)
}
