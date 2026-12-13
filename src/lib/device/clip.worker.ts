// Web Worker: runs CLIP's image model in the browser (WebAssembly), so photos
// never leave the device. The model files are downloaded once from Hugging Face
// (pinned revision) and cached by the browser. The WebAssembly runtime is served
// from this app, not a third-party CDN.
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } from '@huggingface/transformers'
import type { PreTrainedModel, Processor } from '@huggingface/transformers'
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { classifyEmbedding } from './classify.ts'
import type { PromptSets } from './classify.ts'
import prompts from './clipPrompts.json'
import { DEVICE_MODEL_DTYPE } from './model.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

env.allowLocalModels = false
env.useBrowserCache = true
// Load the WebAssembly runtime straight from this app (the browser caches it as
// usual). The library's own cache would load it from a blob: URL, which the
// site's Content-Security-Policy blocks on purpose.
env.useWasmCache = false
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }
  // Multithreading needs cross-origin isolation, which this app doesn't enable.
  env.backends.onnx.wasm.numThreads = 1
}

const P = prompts as PromptSets
const post = (m: FromWorker) => self.postMessage(m)

let loading: Promise<{ processor: Processor; model: PreTrainedModel }> | null = null

function load() {
  if (loading) return loading
  const files = new Map<string, { loaded: number; total: number }>()
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    // Only the model weights are big enough to be worth a progress bar; the
    // config files are a few KB and would make the total jump around.
    if (p.status === 'progress' && p.file?.endsWith('.onnx')) {
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 })
      let loaded = 0
      let total = 0
      for (const f of files.values()) {
        loaded += f.loaded
        total += f.total
      }
      post({ type: 'progress', loadedBytes: loaded, totalBytes: total })
    }
  }
  loading = (async () => {
    const processor = await AutoProcessor.from_pretrained(P.model, { revision: P.revision, progress_callback })
    const model = await CLIPVisionModelWithProjection.from_pretrained(P.model, {
      revision: P.revision,
      device: 'wasm',
      dtype: DEVICE_MODEL_DTYPE,
      progress_callback,
    })
    post({ type: 'ready', backend: 'wasm' })
    return { processor, model }
  })()
  loading.catch(() => {
    loading = null
  })
  return loading
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  try {
    if (msg.type === 'load') {
      await load()
      return
    }
    const { processor, model } = await load()
    const start = performance.now()
    const image = await RawImage.fromBlob(msg.image)
    const { image_embeds } = await model(await processor(image))
    const result = classifyEmbedding(image_embeds.data as Float32Array, P)
    post({ type: 'result', id: msg.id, result, ms: Math.round(performance.now() - start) })
  } catch (err) {
    post({ type: 'error', id: msg.type === 'classify' ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) })
  }
}
