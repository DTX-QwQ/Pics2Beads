import { decodeImage, type SourceImage } from './browser'
import { parseSavedWork, readWorkFile, type SavedWork } from './workFile'
import type { CropRegion } from '../workers/messages'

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

async function readCurrentWork() {
  const db = await database()
  const record = await new Promise<unknown>((resolve, reject) => {
    const request = db.transaction('workspace').objectStore('workspace').get('current')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return record === undefined ? null : parseSavedWork(record)
}

export async function loadWork(file?: File) {
  const record = file ? await readWorkFile(file) : await readCurrentWork()
  if (!record) return null
  const { file: original, ...fields } = record
  const source = await decodeImage(original)
  const crop = record.crop === undefined ? fullCrop(source) : record.crop
  if (!crop || !validCrop(crop, source)) {
    URL.revokeObjectURL(source.previewUrl)
    throw new Error('作品裁剪区超出原图。')
  }
  return { ...fields, source, crop }
}

/** Exiting clears only the automatic recovery slot, in the same queue as edits. */
export async function saveCurrentWork(work: SavedWork | null, isLatest: () => boolean): Promise<void> {
  const db = await database()
  // Skip superseded snapshots before enqueueing. IndexedDB then serializes
  // readwrite transactions on this store in creation order.
  if (!isLatest()) return
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore('workspace')
    if (work) store.put(work, 'current')
    else store.delete('current')
    // This is the only request. Start committing now, before a fast reload
    // can discard pending request callbacks. Report success only on complete.
    tx.commit?.()
  })
}
