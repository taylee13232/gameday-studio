// Cloudflare configuration for GameDay Studio (read by the Cloudflare Vite plugin).
//
// - The React app in src/ is built into static files and served as assets.
// - Only requests to /api/* run the Worker in worker/index.ts.
// - Secrets (the AI key, the access code) are never written here. Their values are set in
//   .dev.vars locally or as encrypted Cloudflare secrets.
import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'gameday-studio',
    compatibilityDate: '2026-12-01',
    entrypoint,
    env: {
      // Demo-only deployment: no secrets are declared, so the Worker deploys without any
      // and AI stays off (the server treats a missing key or access code as demo mode).
      // To switch paid AI on later (needs approval and credits), first set the secret
      // values in Cloudflare, then declare them here:
      //   ANTHROPIC_API_KEY: bindings.secret(),
      //   ACCESS_CODE: bindings.secret(), // at least 12 characters
      // A declared secret without a value makes the deploy fail.
      // 'demo' keeps AI off even if a key is ever set (an off switch for spending).
      // The deployed site runs in demo mode; change to 'auto' only when AI is approved.
      AI_MODE: bindings.text('demo'),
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
