// GameDay Studio server (Cloudflare Worker).
// Only requests to /api/* reach this code; the website itself is served as
// static files. The AI key lives only here, as a secret, never in the browser.
import type { HealthResponse } from '../shared/types.ts'
import { demoProvider } from './ai/demo.ts'
import type { AnalysisProvider } from './ai/provider.ts'
import { json } from './http.ts'
import { handleAnalyze } from './routes/analyze.ts'

export interface Env {
  /** Set in .dev.vars locally or as a Cloudflare secret. Optional: without it the app runs in demo mode. */
  ANTHROPIC_API_KEY?: string
}

/** Picks the analysis provider. The live (Claude) provider is added in Stage 4. */
function providerFor(_env: Env): AnalysisProvider {
  return demoProvider
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const provider = providerFor(env)
      const body: HealthResponse = { ok: true, service: 'gameday-studio', aiMode: provider.mode }
      return json(body)
    }

    if (url.pathname === '/api/analyze') {
      return handleAnalyze(request, providerFor(env))
    }

    return json({ ok: false, error: 'Not found' }, 404)
  },
} satisfies ExportedHandler<Env>
