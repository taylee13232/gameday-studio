// @vitest-environment node
// Live (Claude) analysis: request shape, limits, answer handling, and errors.
// Uses a fake Anthropic API; no real requests are made and nothing is billed.
import { describe, expect, it } from 'vitest'
import type { AnalyzeResponse } from '../shared/analysis.ts'
import { ANALYSIS_REQUEST_OVERHEAD_TOKENS, ANALYSIS_PER_PHOTO_TEXT_TOKENS, requestCostUsd } from '../shared/pricing.ts'
import { SYSTEM_PROMPT, answerSchema, cleanText, createClaudeProvider } from './ai/claude.ts'
import { readJpegSize, toBase64 } from './jpeg.ts'
import { handleAnalyze } from './routes/analyze.ts'
import { fakeAnthropic, fakeJpeg, liveRequest } from './test/helpers.ts'

function setup(opts: Parameters<typeof fakeAnthropic>[0] = {}, model: 'claude-haiku-5-5' | 'claude-opus-5-5' = 'claude-haiku-5-5') {
  const api = fakeAnthropic(opts)
  const provider = createClaudeProvider({ apiKey: 'test-key-not-real', model, fetch: api.fetch, baseURL: 'http://127.0.0.1:1', maxRetries: 0 })
  const send = async (req: Request) => {
    const res = await handleAnalyze(req, provider)
    return { status: res.status, body: (await res.json()) as AnalyzeResponse & { code?: string; error?: string } }
  }
  return { api, send }
}

const photo = (id: string, w = 1200, h = 900) => ({ id, jpeg: fakeJpeg(w, h) })

describe('live analysis request to Claude', () => {
  it('sends resized JPEGs, the fixed model, an output cap and a JSON schema; returns AI results and the real cost', async () => {
    const { api, send } = setup({ usage: { input_tokens: 4321, output_tokens: 222 } })
    const a = photo('photo-a')
    const b = photo('photo-b', 900, 1200)
    const { status, body } = await send(liveRequest([a, b]))
    expect(status).toBe(200)

    expect(api.calls).toHaveLength(1)
    const call = api.calls[0]
    expect(call.url).toMatch(/\/v1\/messages$/)
    // The SDK sends the key in a header; it is never in the body.
    expect(call.headers.get('authorization') ?? call.headers.get('x-api-key')).toContain('test-key-not-real')
    expect(JSON.stringify(call.body)).not.toContain('test-key-not-real')
    expect(call.body.model).toBe('claude-haiku-5-5')
    expect(call.body.max_tokens).toBe(1000 + 400 * 2)
    expect(call.body.output_config.effort).toBe('low')
    expect(call.body.output_config.format.type).toBe('json_schema')
    expect(call.body.output_config.format.schema.properties.photos.items.properties.ref.enum).toEqual(['p1', 'p2'])
    // No sampling parameters or prefill (rejected by Haiku 5.5).
    expect(call.body).not.toHaveProperty('temperature')
    expect(call.body.messages).toHaveLength(1)
    expect(call.body.messages[0].role).toBe('user')
    const images = call.body.messages[0].content.filter((c) => c.type === 'image')
    expect(images.map((i) => i.source)).toEqual([
      { type: 'base64', media_type: 'image/jpeg', data: toBase64(a.jpeg) },
      { type: 'base64', media_type: 'image/jpeg', data: toBase64(b.jpeg) },
    ])
    // Photo ids never go to Anthropic; short refs do.
    expect(JSON.stringify(call.body)).not.toContain('photo-a')
    expect(call.body.system).toMatch(/never who/i)
    expect(call.body.system).toMatch(/jersey numbers/i)

    expect(body.mode).toBe('live')
    expect(body.failed).toEqual([])
    expect(body.results.map((r) => [r.photoId, r.source, r.category])).toEqual([
      ['photo-a', 'ai', 'game-action'],
      ['photo-b', 'ai', 'game-action'],
    ])
    expect(body.usage).toEqual({
      model: 'claude-haiku-5-5',
      inputTokens: 4321,
      outputTokens: 222,
      costUsd: requestCostUsd('claude-haiku-5-5', 4321, 222),
    })
    expect(body.usage!.costUsd).toBeCloseTo((4321 * 0.1 + 222 * 0.5) / 1e6, 12)
  })

  it('maps answers back by reference, reports missing or invalid ones as failed, and strips jersey numbers', async () => {
    const { send } = setup({
      answer: () => [
        { ref: 'p2', category: 'celebration', description: 'Player #23 celebrates with number 5 after the goal.', action: 'celebrating #23' },
        { ref: 'p2', category: 'crowd' }, // duplicate: ignored
        { ref: 'p3', category: 'not-a-category' }, // invalid: failed
        { ref: 'p9' }, // unknown ref: ignored
      ],
    })
    const { body } = await send(liveRequest([photo('a1'), photo('b2'), photo('c3')]))
    expect(body.results).toHaveLength(1)
    expect(body.results[0]).toMatchObject({ photoId: 'b2', category: 'celebration', source: 'ai' })
    expect(body.results[0].description).toBe('Player celebrates with after the goal.')
    expect(body.results[0].attributes.action).toBe('celebrating')
    expect(body.failed.map((f) => f.id).sort()).toEqual(['a1', 'c3'])
  })

  it('treats a refusal as failed photos but still reports what the request cost', async () => {
    const { send } = setup({ stopReason: 'refusal' })
    const { status, body } = await send(liveRequest([photo('a1'), photo('b2')]))
    expect(status).toBe(200)
    expect(body.results).toEqual([])
    expect(body.failed).toHaveLength(2)
    expect(body.usage?.costUsd).toBeGreaterThan(0)
  })

  it('turns AI service errors into clear messages without details from the provider', async () => {
    for (const [apiStatus, httpStatus, code] of [
      [401, 502, 'ai-auth'],
      [403, 502, 'ai-auth'],
      [429, 429, 'ai-busy'],
      [400, 502, 'ai-rejected'],
      [500, 502, 'ai-error'],
    ] as const) {
      const { send } = setup({ status: apiStatus })
      const { status, body } = await send(liveRequest([photo('a1')]))
      expect([apiStatus, status, body.code]).toEqual([apiStatus, httpStatus, code])
      expect(body.error).not.toContain('simulated')
      expect(body.error).not.toContain('test-key')
    }
  })
})

describe('live analysis limits (checked before any AI call)', () => {
  it('rejects bad uploads', async () => {
    const cases: [string, Request, number][] = [
      ['JSON instead of photos', new Request('https://x/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"photos":[{"id":"a","width":1,"height":1}]}' }), 409],
      ['plain text', new Request('https://x/api/analyze', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }), 415],
      ['too many photos', liveRequest(Array.from({ length: 11 }, (_, i) => photo(`p${i}`))), 400],
      ['missing image', liveRequest([{ id: 'a1' }]), 400],
      ['not a JPEG', liveRequest([{ id: 'a1', jpeg: 'GIF89a not a jpeg' }]), 400],
      ['too many pixels', liveRequest([photo('a1', 2000, 1500)]), 413],
      ['file too big', liveRequest([{ id: 'a1', jpeg: fakeJpeg(1200, 900, 2 * 1024 * 1024) }]), 413],
      ['bad ids', liveRequest([{ id: '../../etc', jpeg: fakeJpeg(10, 10) }]), 400],
    ]
    for (const [name, req, expected] of cases) {
      const { api, send } = setup()
      const { status } = await send(req)
      expect([name, status]).toEqual([name, expected])
      expect(api.calls, name).toHaveLength(0)
    }
  })

  it('uses the real image size, not the size the browser claims', async () => {
    const { api, send } = setup()
    const req = liveRequest([photo('a1', 1800, 1200)], { meta: { photos: [{ id: 'a1', width: 100, height: 100 }] } })
    expect((await send(req)).status).toBe(413)
    expect(api.calls).toHaveLength(0)
  })

  it('refuses a request whose worst-case cost is above the per-request cap', async () => {
    // 10 large photos on Opus would cost more than $0.05 in the worst case.
    const { api, send } = setup({}, 'claude-opus-5-5')
    const res = await send(liveRequest(Array.from({ length: 10 }, (_, i) => photo(`p${i}`, 1600, 1600))))
    expect(res.status).toBe(413)
    expect(api.calls).toHaveLength(0)
  })

  it('accepts a full batch of 10 typical photos on Haiku', async () => {
    const { api, send } = setup()
    const res = await send(liveRequest(Array.from({ length: 10 }, (_, i) => photo(`p${i}`))))
    expect(res.status).toBe(200)
    expect(api.calls).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('reads JPEG sizes and rejects non-JPEGs', () => {
    expect(readJpegSize(fakeJpeg(1200, 800))).toEqual({ width: 1200, height: 800 })
    expect(readJpegSize(new TextEncoder().encode('hello world, not a jpeg'))).toBeNull()
    expect(readJpegSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull()
  })

  it('base64-encodes large buffers like the standard encoder', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 31) % 256)
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
  })

  it('removes jersey numbers and trims long text', () => {
    expect(cleanText('Guard #3 drives baseline', 100)).toBe('Guard drives baseline')
    expect(cleanText('The player in the 12 jersey shoots', 100)).toBe('The player shoots')
    expect(cleanText('Wearing No. 7, a forward heads the ball', 100)).toBe('Wearing, a forward heads the ball')
    expect(cleanText('Two players battle for a rebound in the 4th quarter', 100)).toBe('Two players battle for a rebound in the 4th quarter')
    expect(cleanText('x'.repeat(300), 60)).toHaveLength(60)
  })

  it('the cost estimate overhead covers the real instructions and schema', () => {
    const refs = Array.from({ length: 10 }, (_, i) => `p${i + 1}`)
    // About 3 characters per token is a cautious rule of thumb for English and JSON.
    const chars = SYSTEM_PROMPT.length + JSON.stringify(answerSchema(refs)).length + 'Analyze all 10 photos (p1, ...).'.length
    expect(Math.ceil(chars / 3)).toBeLessThan(ANALYSIS_REQUEST_OVERHEAD_TOKENS)
    expect('Photo p10:'.length / 3).toBeLessThan(ANALYSIS_PER_PHOTO_TEXT_TOKENS)
  })
})
