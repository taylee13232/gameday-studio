// @vitest-environment node
// Server tests: health, /api/analyze validation, and the demo provider.
import { describe, expect, it } from 'vitest'
import type { AnalyzeResponse } from '../shared/analysis.ts'
import { CATEGORY_IDS } from '../shared/analysis.ts'
import worker, { localBaseUrl } from './index.ts'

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

describe('worker', () => {
  it('reports demo mode on /api/health without a key', async () => {
    const res = await call(new Request('https://app.test/api/health'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      service: 'gameday-studio',
      aiMode: 'demo',
      analysisModel: 'claude-haiku-5-5',
      analysisBatchSize: 10,
    })
  })

  it('reports live mode when a key is set, without ever revealing the key', async () => {
    const secret = 'sk-test-not-a-real-key-123'
    const res = await (worker.fetch as unknown as Fetch)(new Request('https://app.test/api/health'), { ANTHROPIC_API_KEY: secret })
    const text = await res.text()
    expect(JSON.parse(text)).toMatchObject({ aiMode: 'live', analysisModel: 'claude-haiku-5-5' })
    expect(text).not.toContain(secret)
    expect(text).not.toContain('sk-')
  })

  it('AI_MODE=demo switches AI off even with a key; a blank key means demo', async () => {
    const health = async (env: object) =>
      ((await (await (worker.fetch as unknown as Fetch)(new Request('https://app.test/api/health'), env)).json()) as { aiMode: string }).aiMode
    expect(await health({ ANTHROPIC_API_KEY: 'k', AI_MODE: 'demo' })).toBe('demo')
    expect(await health({ ANTHROPIC_API_KEY: 'k', AI_MODE: ' Demo ' })).toBe('demo')
    expect(await health({ ANTHROPIC_API_KEY: '   ' })).toBe('demo')
    expect(await health({ ANTHROPIC_API_KEY: 'k', AI_MODE: 'live' })).toBe('live')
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
