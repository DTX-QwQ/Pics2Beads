import { isTauri } from '@tauri-apps/api/core'
import * as browser from './browser'

export const nativeApp = isTauri()

const inputs = {
  image: { title: '导入图片', accept: 'image/*' },
  palette: { title: '导入色卡', accept: '.json,application/json' },
  work: { title: '打开作品', accept: '.pics2beads.json,.json,application/json' },
}

async function pick(kind: keyof typeof inputs): Promise<File | null> {
  const { title, accept } = inputs[kind]
  if (!nativeApp) return browser.pickFile(accept)
  if (kind === 'image' && import.meta.env.VITE_ANDROID === 'true') {
    // Android's photo picker returns an opaque content URI. WebView resolves its
    // display name and MIME type. Copy the bytes before the temporary grant expires.
    const image = await browser.pickFile(accept)
    if (!image) return null
    try {
      return new File([await image.arrayBuffer()], image.name, { type: image.type })
    } catch {
      throw new Error('无法读取所选图片，请检查访问权限或选择本机副本。')
    }
  }
  const native = await import('./native')
  return native.pickFile(title, kind === 'image')
}

export const pickImage = () => pick('image')
export const pickPaletteFile = () => pick('palette')
export const pickWorkFile = () => pick('work')

/** False means the system picker was dismissed. Browser downloads have no completion event. */
export async function saveFile(blob: Blob, fileName: string): Promise<boolean> {
  // A portable work can contain an arbitrary source.name. Never suggest a directory.
  const name = fileName.split(/[\\/]/).pop()!.replace(/[<>:"|?*\u0000-\u001f]/g, '_')
  if (nativeApp) {
    const native = await import('./native')
    return native.saveFile(blob, name)
  }
  browser.saveFile(blob, name)
  return true
}
