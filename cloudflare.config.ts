// Cloudflare configuration for GameDay Studio (read by the Cloudflare Vite plugin).
//
// - The React app in src/ is built into static files and served as assets.
// - Only requests to /api/* run the Worker in worker/index.ts.
// - Secrets (the AI key) are never written here. The key is declared in Stage 4
//   and its value is set in .dev.vars locally or as an encrypted Cloudflare secret.
import { defineConfig } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'gameday-studio',
    compatibilityDate: '2026-12-01',
    entrypoint,
    assets: {
      // Unknown paths load the React app (single-page app routing).
      notFoundHandling: 'single-page-application',
      // API paths go to the Worker before static files are checked.
      runWorkerFirst: ['/api/*'],
    },
    observability: { enabled: true },
  },
})
