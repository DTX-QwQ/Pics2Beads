import type { Palette } from '../models/pattern'
import type { SourceImage } from '../platform/browser'
import type { ConversionMessage, ConversionOptions, ConversionReply, ConversionResult, TaskIdentity } from './messages'

export interface ConversionRequest extends ConversionOptions, TaskIdentity {
  source: SourceImage
  palette: Palette
}

function paletteBytes(palette: Palette): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(palette.colors.length * 3)
  palette.colors.forEach(({ hex }, i) => {
    const rgb = Number.parseInt(hex.slice(1), 16)
    bytes.set([rgb >>> 16, (rgb >>> 8) & 255, rgb & 255], i * 3)
  })
  return bytes
}

export class ConversionClient {
  private worker?: Worker
  private cachedImageId?: string
  private latest?: ConversionRequest
  private tail = Promise.resolve()
  private rejectActive?: (error: Error) => void

  convert(request: ConversionRequest): Promise<ConversionResult> {
    // While WASM is busy, only start the most recent queued configuration.
    this.latest = request
    const result = this.tail.then(() => {
      if (this.latest !== request) throw new Error('已有更新的转换请求。')
      this.latest = undefined
      return this.send(request)
    })
    this.tail = result.then(() => {}, () => {})
    return result
  }

  private send(request: ConversionRequest): Promise<ConversionResult> {
    const { source, palette, ...params } = request
    const worker = this.getWorker()
    const rgb = paletteBytes(palette)
    const message: ConversionMessage = {
      ...params,
      bindingsUrl: new URL(import.meta.env.BASE_URL + 'wasm/bead_wasm.js', document.baseURI).href,
      imageId: source.previewUrl,
      rgb,
    }
    const buffers: Transferable[] = [rgb.buffer]
    if (this.cachedImageId !== message.imageId) {
      // Transfer a one-time copy so the workspace retains its decoded source
      // for a retry even if the worker fails and must be recreated.
      const rgba = new Uint8Array(source.rgba)
      message.pixels = { width: source.width, height: source.height, rgba }
      buffers.push(rgba.buffer)
    }
    return new Promise((resolve, reject) => {
      this.rejectActive = reject
      worker.onmessage = ({ data }: MessageEvent<ConversionReply>) => {
        worker.onmessage = null
        if (data.taskId !== params.taskId || data.workVersion !== params.workVersion) {
          this.stopWorker(new Error('图纸任务编号不匹配，请重新生成。'))
        } else if ('error' in data) {
          this.stopWorker(new Error(data.error))
        } else {
          this.rejectActive = undefined
          this.cachedImageId = message.imageId
          resolve(data)
        }
      }
      try {
        worker.postMessage(message, buffers)
      } catch {
        this.stopWorker(new Error('无法传送转换数据，请重新生成图纸。'))
      }
    })
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('./convert.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = worker.onmessageerror = () => {
      this.stopWorker(new Error('后台转换中断，请重新生成图纸。'))
    }
    this.worker = worker
    return worker
  }

  private stopWorker(error: Error) {
    if (this.worker) {
      this.worker.onmessage = this.worker.onmessageerror = this.worker.onerror = null
      this.worker.terminate()
      this.worker = undefined
    }
    this.cachedImageId = undefined
    this.rejectActive?.(error)
    this.rejectActive = undefined
  }

  dispose() {
    this.latest = undefined
    this.stopWorker(new Error('工作台已关闭。'))
  }
}
