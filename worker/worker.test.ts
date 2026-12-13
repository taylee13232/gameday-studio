// @vitest-environment node
// Server tests: health, /api/analyze validation, and the demo provider.
import { beforeEach, describe, expect, it } from 'vitest'
import type { AnalyzeResponse } from '../shared/analysis.ts'
import { CATEGORY_IDS } from '../shared/analysis.ts'
import worker, { localBaseUrl } from './index.ts'
import { MemoryLimiter, RATE_RULES, accessConfig, codesMatch, crossSite, limiter } from './security.ts'

const env = {}
type Fetch = (req: Request, env: object) => Promise<Response>
const call = (req: Request) => (worker.fetch as unknown as Fetch)(req, env)

function analyze(body: unknown, init: RequestInit = {}) {
  return call(
    new Request('https://app.test/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...init,
    }),
  )
}

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `photo-${i}`, width: 1200, height: 800 }))

beforeEach(() => limiter.reset())

const CODE = 'test-access-code-0123'
const LIVE = { ANTHROPIC_API_KEY: 'sk-test-not-a-real-key-123', ACCESS_CODE: CODE }
const health = (env: object, headers: Record<string, string> = {}) =>
  (worker.fetch as unknown as Fetch)(new Request('https://app.test/api/health', { headers }), env)

describe('worker', () => {
  it('reports demo mode on /api/health without a key', async () => {
    const res = await call(new Request('https://app.test/api/health'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      service: 'gameday-studio',
      aiMode: 'demo',
      aiAvailable: false,
      analysisModel: 'claude-haiku-5-5',
      analysisBatchSize: 10,
    })
  })

  it('reports live mode only with the right access code, without ever revealing the key', async () => {
    const res = await health(LIVE, { 'x-access-code': CODE })
    const text = await res.text()
    expect(JSON.parse(text)).toMatchObject({ aiMode: 'live', aiAvailable: true, analysisModel: 'claude-haiku-5-5' })
    expect(text).not.toContain(LIVE.ANTHROPIC_API_KEY)
    expect(text).not.toContain('sk-')
    expect(text).not.toContain(CODE)
    // No code: demo, but the app learns AI can be unlocked.
    expect(await (await health(LIVE)).json()).toMatchObject({ aiMode: 'demo', aiAvailable: true })
  })

  it('AI_MODE=demo switches AI off even with a key; a blank key means demo', async () => {
    const mode = async (env: object) => ((await (await health(env, { 'x-access-code': CODE })).json()) as { aiMode: string }).aiMode
    expect(await mode({ ...LIVE, AI_MODE: 'demo' })).toBe('demo')
    expect(await mode({ ...LIVE, AI_MODE: ' Demo ' })).toBe('demo')
    expect(await mode({ ...LIVE, ANTHROPIC_API_KEY: '   ' })).toBe('demo')
    expect(await mode({ ...LIVE, AI_MODE: 'live' })).toBe('live')
  })

  it('keeps AI off when a key is set but the access code is missing or too short', async () => {
    for (const ACCESS_CODE of [undefined, '', '   ', 'short-code']) {
      const env = { ANTHROPIC_API_KEY: 'sk-test', ACCESS_CODE }
      expect(await (await health(env, { 'x-access-code': ACCESS_CODE ?? 'x' })).json()).toMatchObject({ aiMode: 'demo', aiAvailable: false })
    }
    expect(accessConfig(' twelve-chars ')).toEqual({ state: 'ready', code: 'twelve-chars' })
  })

  it('refuses a wrong access code, then locks the address out after 5 tries', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await health(LIVE, { 'x-access-code': `wrong-code-${i}`, 'cf-connecting-ip': '203.0.113.9' })
      expect(res.status).toBe(401)
      expect(((await res.json()) as { code: string }).code).toBe('access-denied')
    }
    const locked = await health(LIVE, { 'x-access-code': CODE, 'cf-connecting-ip': '203.0.113.9' })
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(500)
    // Another address is unaffected.
    expect((await health(LIVE, { 'x-access-code': CODE, 'cf-connecting-ip': '198.51.100.7' })).status).toBe(200)
    // A huge header is refused without hashing it as a match.
    expect((await health(LIVE, { 'x-access-code': 'x'.repeat(5000), 'cf-connecting-ip': '198.51.100.8' })).status).toBe(401)
  })

  it('without the code, a live server answers with free demo results and never calls the AI', async () => {
    const res = await (worker.fetch as unknown as Fetch)(
      new Request('https://app.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ photos: photos(2) }) }),
      { ...LIVE, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' },
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as AnalyzeResponse).mode).toBe('demo')
  })

  it('rate-limits paid AI requests per address', async () => {
    const headers = { 'x-access-code': CODE, 'cf-connecting-ip': '192.0.2.1' }
    for (let i = 0; i < RATE_RULES.live.limit; i++) expect((await health(LIVE, headers)).status).toBe(200)
    const res = await health(LIVE, headers)
    expect(res.status).toBe(429)
    expect(((await res.json()) as { code: string }).code).toBe('rate-limited')
    expect(res.headers.get('retry-after')).toBeTruthy()
  })

  it('refuses requests from other websites', async () => {
    const post = (headers: Record<string, string>) =>
      call(new Request('https://app.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ photos: photos(1) }) }))
    expect((await post({ origin: 'https://evil.example' })).status).toBe(403)
    expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post({ origin: 'https://app.test', 'sec-fetch-site': 'same-origin' })).status).toBe(200)
    expect(crossSite(new Request('https://app.test/api/health'))).toBe(false)
  })

  it('sends no-sniff and no-store headers on API responses', async () => {
    const res = await health({})
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('only accepts a localhost test address for the AI API', () => {
    expect(localBaseUrl('http://127.0.0.1:4999')).toBe('http://127.0.0.1:4999')
    expect(localBaseUrl('http://localhost:4999')).toBe('http://localhost:4999')
    expect(localBaseUrl('https://evil.example.com')).toBeUndefined()
    expect(localBaseUrl('http://127.0.0.1.evil.com')).toBeUndefined()
    expect(localBaseUrl('not a url')).toBeUndefined()
    expect(localBaseUrl(undefined)).toBeUndefined()
  })

  it('demo mode refuses photo uploads', async () => {
    const form = new FormData()
    form.append('meta', '{"photos":[]}')
    const res = await call(new Request('https://app.test/api/analyze', { method: 'POST', body: form }))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { code: string }).code).toBe('mode-mismatch')
  })

  it('returns JSON 404 for unknown API paths', async () => {
    const res = await call(new Request('https://app.test/api/nope'))
    expect(res.status).toBe(404)
    expect(((await res.json()) as { ok: boolean }).ok).toBe(false)
  })

  it('rejects the wrong method, content type, size, and malformed input', async () => {
    expect((await call(new Request('https://app.test/api/analyze'))).status).toBe(405)
    expect((await analyze({ photos: photos(1) }, { headers: { 'content-type': 'text/plain' } })).status).toBe(415)
    expect((await analyze('{not json')).status).toBe(400)
    expect((await analyze('x'.repeat(70 * 1024))).status).toBe(413)
    const bad = [
      {},
      { photos: [] },
      { photos: photos(201) },
      { photos: [{ id: '../etc', width: 10, height: 10 }] },
      { photos: [{ id: 'a', width: 10, height: 10 }, { id: 'a', width: 10, height: 10 }] },
      { photos: [{ id: 'a', width: 0, height: 10 }] },
      { photos: [{ id: 'a', width: 10.5, height: 10 }] },
      { photos: ['a'] },
    ]
    for (const body of bad) {
      const res = await analyze(body)
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400)
      expect(typeof ((await res.json()) as { error?: unknown }).error).toBe('string')
    }
  })

  it('returns one clearly labeled demo result per photo, the same every time', async () => {
    const input = photos(60)
    const a = (await (await analyze({ photos: input })).json()) as AnalyzeResponse
    const b = (await (await analyze({ photos: input })).json()) as AnalyzeResponse
    expect(a.mode).toBe('demo')
    expect(a.results.map((r) => r.photoId)).toEqual(input.map((p) => p.id))
    expect(a).toEqual(b)
    for (const r of a.results) {
      expect(r.source).toBe('demo')
      expect(CATEGORY_IDS).toContain(r.category)
      expect(r.description).toMatch(/demo placeholder/i)
      expect(r.description).toMatch(/not an AI description/i)
    }
    expect(a.failed).toEqual([])
    expect(a.usage).toBeUndefined()
    // Spread across several categories so the Organize screen can be exercised.
    expect(new Set(a.results.map((r) => r.category)).size).toBeGreaterThanOrEqual(4)
  })
})

describe('security helpers', () => {
  it('compares access codes exactly', async () => {
    expect(await codesMatch('abc-123-xyz-000', 'abc-123-xyz-000')).toBe(true)
    expect(await codesMatch('abc-123-xyz-001', 'abc-123-xyz-000')).toBe(false)
    expect(await codesMatch('', 'abc-123-xyz-000')).toBe(false)
  })

  it('counts hits in a sliding window', () => {
    const l = new MemoryLimiter()
    const rule = { limit: 2, windowMs: 1000 }
    expect(l.hit('k', rule, 0).ok).toBe(true)
    expect(l.hit('k', rule, 100).ok).toBe(true)
    const third = l.hit('k', rule, 200)
    expect(third.ok).toBe(false)
    expect(third.retryAfterS).toBe(1)
    expect(l.hit('k', rule, 1001).ok).toBe(true)
    expect(l.hit('other', rule, 200).ok).toBe(true)
  })

  it('stays bounded when flooded with new addresses', () => {
    const l = new MemoryLimiter(100)
    for (let i = 0; i < 1000; i++) l.hit(`ip-${i}`, { limit: 5, windowMs: 60_000 }, i)
    expect((l as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(100)
  })
})
