import { open, save } from '@tauri-apps/plugin-dialog'
import { readFile, writeFile } from '@tauri-apps/plugin-fs'

const imageTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
  svg: 'image/svg+xml', ico: 'image/x-icon', heic: 'image/heic', heif: 'image/heif',
}

// Only decode a display name. The original URI carries the provider's access grant.
function displayName(path: string, image: boolean): string {
  if (!/^(file|content):\/\//i.test(path)) return path.split(/[\\/]/).pop()!
  try {
    const leaf = new URL(path).pathname.split('/').pop()!
    const name = decodeURIComponent(leaf).split(/[\\/:]/).pop()
    if (name?.includes('.')) return name
  } catch {
    // Some document providers supply an opaque ID instead of a filename.
  }
  return image ? '导入图片' : '导入文件.json'
}

export async function pickFile(title: string, image: boolean): Promise<File | null> {
  const path = await open({
    title,
    multiple: false,
    directory: false,
    pickerMode: 'document',
    filters: [image ? { name: '图片', extensions: Object.keys(imageTypes) }
      : { name: 'JSON 文件', extensions: ['json'] }],
  })
  if (path === null) return null
  try {
    const bytes = await readFile(path)
    const name = displayName(path, image)
    const type = image ? imageTypes[name.split('.').pop()!.toLowerCase()] ?? '' : 'application/json'
    return new File([bytes], name, { type })
  } catch {
    throw new Error('无法读取所选文件，请检查访问权限或选择本机副本。')
  }
}

export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const extension = name.split('.').pop()!
  const work = extension === 'json'
  try {
    const path = await save({
      title: work ? '保存作品' : extension === 'csv' ? '保存备料清单' : '保存图纸',
      defaultPath: name,
      filters: [{ name: work ? '拼豆作品' : extension.toUpperCase(), extensions: [extension] }],
    })
    if (path === null) return false
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
    if (import.meta.env.VITE_ANDROID === 'true' && path.startsWith('content://com.android.providers.downloads.documents/document/')) {
      // The Downloads provider samples the length when plugin-fs detaches its
      // descriptor, before Rust writes the bytes. Reopen without truncating so
      // Files sees the completed size. Some providers disallow append.
      await writeFile(path, new Uint8Array(), { append: true, create: false }).catch(() => {})
    }
    return true
  } catch {
    throw new Error('保存失败，请检查剩余空间和写入权限，或换个位置重试。')
  }
}
