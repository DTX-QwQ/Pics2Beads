export interface ConversionOptions {
  width: number
  height: number
  maxColors: number | 'all'
  dither: boolean
  cleanup: boolean
}

export interface TaskIdentity {
  taskId: number
  workVersion: number
}

export interface ConversionMessage extends ConversionOptions, TaskIdentity {
  bindingsUrl: string
  imageId: string
  pixels?: { width: number; height: number; rgba: Uint8Array<ArrayBuffer> }
  rgb: Uint8Array<ArrayBuffer>
}

export interface ConversionResult extends TaskIdentity {
  matrix: Uint32Array<ArrayBuffer>
}

export type ConversionReply = ConversionResult | (TaskIdentity & { error: string })
