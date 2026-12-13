// GameDay Studio server (Cloudflare Worker).
// Only requests to /api/* reach this code; the website itself is served as
// static files. The AI key lives only here, as a secret, never in the browser.
import { ANALYSIS_BATCH_SIZE, DEFAULT_ANALYSIS_MODEL } from '../shared/pricing.ts'
import type { HealthResponse } from '../shared/types.ts'
import { createClaudeProvider } from './ai/claude.ts'
import { demoProvider } from './ai/demo.ts'
import type { AnalysisProvider } from './ai/provider.ts'
import { json } from './http.ts'
import { createClaudeCaptionProvider } from './captions/claude.ts'
import { demoCaptionProvider } from './captions/demo.ts'
import type { CaptionProvider } from './captions/provider.ts'
import { handleAnalyze } from './routes/analyze.ts'
import { handleCaptions } from './routes/captions.ts'

export interface Env {
  /** Set in .dev.vars locally or as a Cloudflare secret. Without it the app runs in demo mode. */
  ANTHROPIC_API_KEY?: string
  /** "demo" forces demo mode even when a key is set (an off switch for AI spending). */
  AI_MODE?: string
  /** Local testing only: point at a mock Anthropic API. Ignored unless it is a localhost URL. */
  ANTHROPIC_BASE_URL?: string
}

export function localBaseUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost') ? value : undefined
  } catch {
    return undefined
  }
}

export function providerFor(env: Env): AnalysisProvider {
  const key = env.ANTHROPIC_API_KEY?.trim()
  if (!key || env.AI_MODE?.trim().toLowerCase() === 'demo') return demoProvider
  return createClaudeProvider({ apiKey: key, model: DEFAULT_ANALYSIS_MODEL, baseURL: localBaseUrl(env.ANTHROPIC_BASE_URL) })
}

export function captionProviderFor(env: Env): CaptionProvider {
  const key = env.ANTHROPIC_API_KEY?.trim()
  if (!key || env.AI_MODE?.trim().toLowerCase() === 'demo') return demoCaptionProvider
  return createClaudeCaptionProvider({ apiKey: key, model: DEFAULT_ANALYSIS_MODEL, baseURL: localBaseUrl(env.ANTHROPIC_BASE_URL) })
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const provider = providerFor(env)
      const body: HealthResponse = {
        ok: true,
        service: 'gameday-studio',
        aiMode: provider.mode,
        analysisModel: provider.model,
        analysisBatchSize: ANALYSIS_BATCH_SIZE,
      }
      return json(body)
    }

    if (url.pathname === '/api/analyze') {
      return handleAnalyze(request, providerFor(env))
    }

    if (url.pathname === '/api/captions') {
      return handleCaptions(request, captionProviderFor(env))
    }

    return json({ ok: false, error: 'Not found' }, 404)
  },
} satisfies ExportedHandler<Env>
