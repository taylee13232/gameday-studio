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
import { ACCESS_HEADER, RATE_RULES, accessConfig, clientKey, codesMatch, crossSite, limiter } from './security.ts'

export interface Env {
  /** Set in .dev.vars locally or as a Cloudflare secret. Without it the app runs in demo mode. */
  ANTHROPIC_API_KEY?: string
  /**
   * Shared code that unlocks the paid AI (at least 12 characters). Set like the key,
   * never in code. With a key but no code, AI stays off.
   */
  ACCESS_CODE?: string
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

/** A key is set and AI isn't switched off. (Whether it may be used also depends on the access code.) */
function aiConfigured(env: Env): string | null {
  const key = env.ANTHROPIC_API_KEY?.trim()
  return key && env.AI_MODE?.trim().toLowerCase() !== 'demo' ? key : null
}

/** The analysis provider for a request: Claude only when AI is set up and the request is unlocked. */
export function providerFor(env: Env, unlocked: boolean): AnalysisProvider {
  const key = aiConfigured(env)
  if (!key || !unlocked) return demoProvider
  return createClaudeProvider({ apiKey: key, model: DEFAULT_ANALYSIS_MODEL, baseURL: localBaseUrl(env.ANTHROPIC_BASE_URL) })
}

export function captionProviderFor(env: Env, unlocked: boolean): CaptionProvider {
  const key = aiConfigured(env)
  if (!key || !unlocked) return demoCaptionProvider
  return createClaudeCaptionProvider({ apiKey: key, model: DEFAULT_ANALYSIS_MODEL, baseURL: localBaseUrl(env.ANTHROPIC_BASE_URL) })
}

let warned = false

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return json({ ok: false, error: 'Not found' }, 404)
    if (crossSite(request)) return json({ ok: false, code: 'forbidden', error: 'Requests from other websites aren’t allowed.' }, 403)

    const ip = clientKey(request)
    const access = accessConfig(env.ACCESS_CODE)
    const aiAvailable = !!aiConfigured(env) && access.state === 'ready'
    if (aiConfigured(env) && access.state !== 'ready' && !warned) {
      warned = true
      console.warn(JSON.stringify({ event: 'ai-locked', reason: access.state === 'off' ? 'no-access-code' : 'access-code-too-short' }))
    }

    // Access code: right code unlocks the paid AI; a wrong one is refused and counted.
    let unlocked = false
    const given = request.headers.get(ACCESS_HEADER)
    if (given !== null && aiAvailable && access.state === 'ready') {
      const wait = limiter.blocked(`fail:${ip}`, RATE_RULES.accessFailure)
      if (wait) return tooMany(wait, 'Too many wrong access codes. Try again later.')
      if (given.length <= 200 && (await codesMatch(given, access.code))) unlocked = true
      else {
        limiter.hit(`fail:${ip}`, RATE_RULES.accessFailure)
        return json({ ok: false, code: 'access-denied', error: 'That access code isn’t right.' }, 401)
      }
    }

    const rate = unlocked ? limiter.hit(`live:${ip}`, RATE_RULES.live) : limiter.hit(`demo:${ip}`, RATE_RULES.demo)
    if (!rate.ok) return tooMany(rate.retryAfterS, 'Too many requests. Wait a minute and try again.')

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const provider = providerFor(env, unlocked)
      const body: HealthResponse = {
        ok: true,
        service: 'gameday-studio',
        aiMode: provider.mode,
        aiAvailable,
        analysisModel: provider.model,
        analysisBatchSize: ANALYSIS_BATCH_SIZE,
      }
      return json(body)
    }

    if (url.pathname === '/api/analyze') {
      return handleAnalyze(request, providerFor(env, unlocked))
    }

    if (url.pathname === '/api/captions') {
      return handleCaptions(request, captionProviderFor(env, unlocked))
    }

    return json({ ok: false, error: 'Not found' }, 404)
  },
} satisfies ExportedHandler<Env>

function tooMany(retryAfterS: number, error: string): Response {
  return json({ ok: false, code: 'rate-limited', error }, 429, { 'retry-after': String(retryAfterS) })
}
