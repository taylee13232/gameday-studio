// @vitest-environment node
// Server tests: health, /api/analyze validation, and the demo provider.
import { describe, expect, it } from 'vitest'
import type { AnalyzeResponse } from '../shared/analysis.ts'
import { CATEGORY_IDS } from '../shared/analysis.ts'
import worker from './index.ts'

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
  it('reports demo mode on /api/health', async () => {
    const res = await call(new Request('https://app.test/api/health'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, service: 'gameday-studio', aiMode: 'demo' })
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
    // Spread across several categories so the Organize screen can be exercised.
    expect(new Set(a.results.map((r) => r.category)).size).toBeGreaterThanOrEqual(4)
  })
})
