/// <reference lib="webworker" />
import type { ConversionMessage, ConversionReply } from './messages'
import type { ConversionSettings } from '../models/pattern'

declare const self: DedicatedWorkerGlobalScope

// Production keeps the bindings and their relative .wasm URL in one versioned directory.
// Runtime loading lets a fresh checkout typecheck before running wasm-pack.
const wasmDir = import.meta.env.WASM_DIR ?? 'wasm'
const bindingsUrl = new URL(import.meta.env.BASE_URL + wasmDir + '/bead_wasm.js', self.location.href).href

interface BeadImage {
  convertPattern(width: number, height: number, rgb: Uint8Array, settings: ConversionSettings, crop: Float64Array): {
    sourceClusterCount?: number
    takeMatrix(): Uint32Array<ArrayBuffer>
    free(): void
  }
  free(): void
}
interface Bindings {
  default(): Promise<unknown>
  BeadImage: new (width: number, height: number, rgba: Uint8Array) => BeadImage
}

let bindings: Bindings | undefined
let cached: { id: string; image: BeadImage } | undefined

async function loadBindings(): Promise<Bindings> {
  if (bindings) return bindings
  try {
    const module: Bindings = await import(/* @vite-ignore */ bindingsUrl)
    await module.default()
    bindings = module
    return module
  } catch {
    throw new Error('无法加载本地转换模块，请刷新页面后重试。')
  }
}

self.onmessage = async ({ data }: MessageEvent<ConversionMessage>) => {
  const identity = { taskId: data.taskId, workVersion: data.workVersion }
  try {
    const wasm = await loadBindings()
    if (data.pixels) {
      cached?.image.free()
      cached = undefined
      const { width, height, rgba } = data.pixels
      cached = { id: data.imageId, image: new wasm.BeadImage(width, height, rgba) }
    }
    if (!cached || cached.id !== data.imageId) throw new Error('原图像素未就绪，请重新生成图纸。')

    const { x, y, width, height } = data.crop
    const result = cached.image.convertPattern(data.width, data.height, data.rgb, data,
      Float64Array.of(x, y, width, height))
    try {
      const matrix = result.takeMatrix()
      self.postMessage({ ...identity, matrix, sourceClusterCount: result.sourceClusterCount } satisfies ConversionReply,
        [matrix.buffer])
    } finally {
      result.free()
    }
  } catch (cause) {
    const error = cause instanceof WebAssembly.RuntimeError
      ? '本地转换模块运行中断。请重试，或缩小原图后再导入。'
      : cause instanceof Error ? cause.message : '生成图纸失败，请重新生成。'
    self.postMessage({ ...identity, error } satisfies ConversionReply)
  }
}
