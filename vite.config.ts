import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Cloudflare plugin runs the Worker (worker/index.ts) inside Vite's dev
// server, so the site and the /api endpoints work together locally exactly as
// they will on Cloudflare.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
})
