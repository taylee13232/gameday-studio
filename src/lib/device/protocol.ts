// Messages between the app and the on-device AI worker.
import type { DeviceResult } from './classify.ts'

export type ToWorker = { type: 'load' } | { type: 'classify'; id: string; image: Blob }

export type FromWorker =
  | { type: 'progress'; loadedBytes: number; totalBytes: number }
  | { type: 'ready'; backend: string }
  | { type: 'result'; id: string; result: DeviceResult; ms: number }
  | { type: 'error'; id?: string; message: string }
