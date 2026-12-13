// Protects paid AI before the app is public.
//
// - Access code: the paid AI runs only for requests carrying the right code in the
//   `x-access-code` header. Everyone else gets demo mode, which costs nothing.
//   If an AI key is set but no strong access code is configured, AI stays off.
// - Rate limits: wrong codes, AI requests and demo requests are each limited.
//   Counts are kept in this Worker instance's memory, so they're approximate
//   (Cloudflare runs many instances). They slow abuse down; the hard money limit
//   is the spend limit set in the Claude Console.
// - Same-origin: requests from other websites are refused.

export const ACCESS_HEADER = 'x-access-code'
/** Shorter codes are treated as missing: AI stays off. */
export const MIN_ACCESS_CODE_LENGTH = 12

export interface RateRule {
  limit: number
  windowMs: number
}

export const RATE_RULES = {
  /** Wrong access codes, per network address. */
  accessFailure: { limit: 5, windowMs: 10 * 60_000 },
  /** Paid AI requests (each up to 10 photos or one caption group), per address. */
  live: { limit: 30, windowMs: 60_000 },
  /** Demo requests and health checks, per address. */
  demo: { limit: 240, windowMs: 60_000 },
} satisfies Record<string, RateRule>

/** Sliding-window counter kept in memory. Old entries are dropped as it goes. */
export class MemoryLimiter {
  private hits = new Map<string, number[]>()
  private readonly maxKeys: number
  constructor(maxKeys = 10_000) {
    this.maxKeys = maxKeys
  }

  /** Counts one hit and says whether it was allowed. */
  hit(key: string, rule: RateRule, now = Date.now()): { ok: boolean; retryAfterS: number } {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < rule.windowMs)
    if (recent.length >= rule.limit) {
      this.hits.set(key, recent)
      return { ok: false, retryAfterS: Math.max(1, Math.ceil((recent[0] + rule.windowMs - now) / 1000)) }
    }
    recent.push(now)
    this.hits.set(key, recent)
    if (this.hits.size > this.maxKeys) this.prune(now)
    return { ok: true, retryAfterS: 0 }
  }

  /** Tests only. */
  reset() {
    this.hits.clear()
  }

  /** Looks without counting. */
  blocked(key: string, rule: RateRule, now = Date.now()): number {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < rule.windowMs)
    return recent.length >= rule.limit ? Math.max(1, Math.ceil((recent[0] + rule.windowMs - now) / 1000)) : 0
  }

  private prune(now: number) {
    const longest = Math.max(...Object.values(RATE_RULES).map((r) => r.windowMs))
    for (const [k, v] of this.hits) if (!v.some((t) => now - t < longest)) this.hits.delete(k)
    // Still too many (a flood of new addresses): forget the oldest half.
    if (this.hits.size > this.maxKeys) [...this.hits.keys()].slice(0, this.hits.size / 2).forEach((k) => this.hits.delete(k))
  }
}

/** One limiter per Worker instance. */
export const limiter = new MemoryLimiter()

export function clientKey(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'local'
}

export type AccessConfig = { state: 'off' } | { state: 'misconfigured' } | { state: 'ready'; code: string }

/** Whether the server's own access code is usable. */
export function accessConfig(code: string | undefined): AccessConfig {
  const c = code?.trim()
  if (!c) return { state: 'off' }
  return c.length >= MIN_ACCESS_CODE_LENGTH ? { state: 'ready', code: c } : { state: 'misconfigured' }
}

async function digest(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
}

/** Compares in constant time (both sides are hashed to the same length first). */
export async function codesMatch(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/**
 * Requests from a browser carry Origin (on POST) or Sec-Fetch-Site. Refuse
 * those that come from another website. Tools without these headers pass, but
 * they still need the access code for anything that costs money.
 */
export function crossSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') return true
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return true
  return false
}
