export interface SourceImage {
  file: File
  previewUrl: string
  /** Reuse the image we sampled when comparing a sheet to its source. */
  image: HTMLImageElement
  width: number
  height: number
  rgba: Uint8ClampedArray
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.hidden = true

    function finish(file: File | null) {
      input.remove()
      resolve(file)
    }

    input.onchange = () => finish(input.files?.[0] ?? null)
    input.oncancel = () => finish(null)
    document.body.append(input)

    try {
      input.click()
    } catch (error) {
      input.remove()
      reject(error)
    }
  })
}

export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.hidden = true
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Some browsers read the blob after the click handler returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

export async function decodeImage(file: File): Promise<SourceImage> {
  const previewUrl = URL.createObjectURL(file)
  const image = new Image()

  try {
    image.src = previewUrl
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    try {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建图片画布')
      context.drawImage(image, 0, 0, width, height)
      const rgba = context.getImageData(0, 0, width, height).data
      return { file, previewUrl, image, width, height, rgba }
    } finally {
      // Release the temporary readback surface. Comparisons use the decoded image.
      canvas.width = canvas.height = 0
    }
  } catch {
    URL.revokeObjectURL(previewUrl)
    throw new Error(`无法读取「${file.name}」。请检查文件是否完整，或另存为 PNG、JPEG、WebP 后重试。`)
  }
}
