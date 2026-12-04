import { createPattern, type Pattern } from '../models/pattern'
import { defaultPitchMm } from '../models/dimensions'
import { decodeImage, type SourceImage } from './browser'
import type { CropRegion } from '../workers/messages'

interface SavedWork {
  schemaVersion: 1
  source: File
  pattern: Pattern
  crop?: CropRegion
  pitchMm?: number
  aspectLocked?: boolean
  edited?: boolean
}

let connection: Promise<IDBDatabase> | undefined

function database(): Promise<IDBDatabase> {
  if (connection) return connection
  connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pics2-beads', 1)
    request.onupgradeneeded = () => { request.result.createObjectStore('workspace') }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); connection = undefined }
      resolve(db)
    }
  }).catch((error: unknown) => {
    connection = undefined
    throw error
  })
  return connection
}

export function fullCrop(source: SourceImage): CropRegion {
  return { x: 0, y: 0, width: source.width, height: source.height }
}

export function validCrop(crop: CropRegion, source: SourceImage): boolean {
  return [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite)
    && crop.x >= 0 && crop.y >= 0 && crop.width > 0 && crop.height > 0
    && crop.x + crop.width <= source.width && crop.y + crop.height <= source.height
}

export async function loadCurrentWork() {
  const db = await database()
  const record = await new Promise<SavedWork | undefined>((resolve, reject) => {
    const request = db.transaction('workspace').objectStore('workspace').get('current')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  if (!record) return null
  if (record.schemaVersion !== 1 || !(record.source instanceof File)) throw new Error('作品格式无效。')
  const pattern = createPattern(record.pattern)
  const pitchMm = record.pitchMm === undefined ? defaultPitchMm : record.pitchMm
  if (!Number.isFinite(pitchMm) || pitchMm <= 0) throw new Error('作品格距无效。')
  if (record.aspectLocked !== undefined && typeof record.aspectLocked !== 'boolean') throw new Error('作品比例锁定设置无效。')
  if (record.edited !== undefined && typeof record.edited !== 'boolean') throw new Error('作品编辑标记无效。')
  const source = await decodeImage(record.source)
  const crop = record.crop === undefined ? fullCrop(source) : record.crop
  if (!crop || !validCrop(crop, source)) {
    URL.revokeObjectURL(source.previewUrl)
    throw new Error('作品裁剪区超出原图。')
  }
  return { source, pattern, crop, pitchMm, pitchEstimated: record.pitchMm === undefined,
    aspectLocked: record.aspectLocked ?? true, edited: record.edited ?? false }
}

export async function saveCurrentWork(work: SavedWork): Promise<void> {
  const db = await database()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.objectStore('workspace').put(work, 'current')
  })
}
