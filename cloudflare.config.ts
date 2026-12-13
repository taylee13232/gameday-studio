// Cloudflare configuration for GameDay Studio (read by the Cloudflare Vite plugin).
//
// - The React app in src/ is built into static files and served as assets.
// - Only requests to /api/* run the Worker in worker/index.ts.
// - Secrets (the AI key) are never written here. The key is declared below and its
//   value is set in .dev.vars locally or as an encrypted Cloudflare secret.
import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'gameday-studio',
    compatibilityDate: '2026-12-01',
    entrypoint,
    env: {
      // The Claude API key. Set its value in .dev.vars locally or as an encrypted
      // Cloudflare secret; never here. Without it, the app runs in demo mode.
      ANTHROPIC_API_KEY: bindings.secret(),
      // The shared code that unlocks paid AI (at least 12 characters). Set it like the key,
      // never here. With a key but no code, AI stays off for everyone.
      ACCESS_CODE: bindings.secret(),
      // Change to 'demo' to turn AI off even when a key is set (an off switch for spending).
      AI_MODE: bindings.text('auto'),
    },
    assets: {
      // Unknown paths load the React app (single-page app routing).
      notFoundHandling: 'single-page-application',
      // API paths go to the Worker before static files are checked.
      runWorkerFirst: ['/api/*'],
    },
    observability: { enabled: true },
  },
})
