// Main-thread side of the on-device AI: starts the worker on first use and
// turns its messages into promises. One photo at a time keeps memory low.
import type { DeviceResult } from './classify.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

export interface DeviceProgress {
  loadedBytes: number
  totalBytes: number
}

export function deviceSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
}

let worker: Worker | null = null
let readyPromise: Promise<void> | null = null
const waiting = new Map<string, { resolve: (r: DeviceResult) => void; reject: (e: Error) => void }>()
let onProgress: ((p: DeviceProgress) => void) | null = null

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./clip.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data
    if (m.type === 'progress') onProgress?.({ loadedBytes: m.loadedBytes, totalBytes: m.totalBytes })
    else if (m.type === 'result') {
      waiting.get(m.id)?.resolve(m.result)
      waiting.delete(m.id)
    } else if (m.type === 'error' && m.id) {
      waiting.get(m.id)?.reject(new Error(m.message))
      waiting.delete(m.id)
    }
  }
  return worker
}

/** Downloads (first time) and loads the model. */
export function loadDeviceModel(progress?: (p: DeviceProgress) => void): Promise<void> {
  onProgress = progress ?? null
  if (readyPromise) return readyPromise
  const w = start()
  readyPromise = new Promise<void>((resolve, reject) => {
    const listener = (e: MessageEvent<FromWorker>) => {
      if (e.data.type === 'ready') {
        w.removeEventListener('message', listener)
        resolve()
      } else if (e.data.type === 'error' && !e.data.id) {
        w.removeEventListener('message', listener)
        reject(new Error(e.data.message))
      }
    }
    w.addEventListener('message', listener)
    w.postMessage({ type: 'load' } satisfies ToWorker)
  })
  readyPromise.catch(() => {
    readyPromise = null
  })
  return readyPromise
}

export function classifyOnDevice(id: string, image: Blob): Promise<DeviceResult> {
  const w = start()
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    w.postMessage({ type: 'classify', id, image } satisfies ToWorker)
  })
}

/** Stops the worker and frees its memory (the downloaded model stays cached). */
export function stopDevice(): void {
  worker?.terminate()
  worker = null
  readyPromise = null
  for (const w of waiting.values()) w.reject(new Error('Stopped.'))
  waiting.clear()
}
