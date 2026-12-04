import type { ConversionSettings } from '../models/pattern'

export interface CropRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface ConversionOptions extends ConversionSettings {
  width: number
  height: number
  crop: CropRegion
  /** Optional one-based indices into the complete palette snapshot. */
  availableIndices?: Uint32Array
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
  sourceClusterCount?: number
}

export type ConversionReply = ConversionResult | (TaskIdentity & { error: string })
