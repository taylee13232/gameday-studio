import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Cloudflare plugin runs the Worker (worker/index.ts) inside Vite's dev
// server, so the site and the /api endpoints work together locally exactly as
// they will on Cloudflare.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  resolve: {
    alias: [
      // On-device AI: use ONNX Runtime's WebAssembly-only build. Transformers.js
      // imports the WebGPU build, which pulls in a 27 MB runtime file; Cloudflare
      // serves files up to 25 MiB. The app serves the 14 MB plain runtime itself
      // (see src/lib/device/clip.worker.ts).
      {
        find: /^onnxruntime-web\/webgpu$/,
        replacement: resolve(dirname(fileURLToPath(import.meta.url)), 'node_modules/onnxruntime-web/dist/ort.wasm.min.mjs'),
      },
    ],
  },
})
