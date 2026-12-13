// Test helpers: tiny fake JPEGs and a fake Anthropic Messages API.
// Nothing here contacts a real service.

/** Smallest byte sequence our JPEG checks accept: SOI, APP0, SOF0 with the given size, EOI. */
export function fakeJpeg(width: number, height: number, extra = 0): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, ...new Array<number>(extra).fill(0), 0xff, 0xd9])
}

export interface FakeEntry {
  ref: string
  category?: string
  shotType?: string
  setting?: string
  groupSize?: string
  action?: string
  description?: string
}

export interface CapturedCall {
  url: string
  headers: Headers
  body: {
    model: string
    max_tokens: number
    system: string
    output_config: { effort: string; format: { type: string; schema: { properties: { photos: { items: { properties: { ref: { enum: string[] } } } } } } } }
    messages: { role: string; content: { type: string; text?: string; source?: { type: string; media_type: string; data: string } }[] }[]
    [k: string]: unknown
  }
}

/** A fake Anthropic API. `answer` builds the reply from the refs sent; `status` simulates errors. */
export function fakeAnthropic(opts: {
  answer?: (refs: string[]) => FakeEntry[]
  status?: number
  stopReason?: string
  usage?: { input_tokens: number; output_tokens: number }
} = {}) {
  const calls: CapturedCall[] = []
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers)
    const raw = input instanceof Request ? await input.text() : String(init?.body ?? '')
    const body = JSON.parse(raw) as CapturedCall['body']
    calls.push({ url, headers, body })
    if (opts.status && opts.status !== 200) {
      return new Response(JSON.stringify({ type: 'error', error: { type: 'error', message: 'simulated' } }), {
        status: opts.status,
        headers: { 'content-type': 'application/json' },
      })
    }
    const refs = body.output_config.format.schema.properties.photos.items.properties.ref.enum
    const entries = (opts.answer ?? ((r) => r.map((ref) => ({ ref }))))(refs).map((e) => ({
      category: 'game-action',
      shotType: 'wide',
      setting: 'playing-area',
      groupSize: 'many',
      action: 'fast break',
      description: 'Players run up the court on a fast break.',
      ...e,
    }))
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [{ type: 'text', text: JSON.stringify({ photos: entries }) }],
        stop_reason: opts.stopReason ?? 'end_turn',
        stop_sequence: null,
        usage: opts.usage ?? { input_tokens: 3000, output_tokens: 200 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  return { calls, fetch: fetchImpl as typeof fetch }
}

export function liveRequest(photos: { id: string; jpeg?: Uint8Array | string; width?: number; height?: number }[], opts: { meta?: unknown } = {}) {
  const form = new FormData()
  form.append('meta', JSON.stringify(opts.meta ?? { photos: photos.map((p) => ({ id: p.id, width: p.width ?? 1200, height: p.height ?? 900 })) }))
  for (const p of photos) {
    if (p.jpeg === undefined) continue
    const data = typeof p.jpeg === 'string' ? new TextEncoder().encode(p.jpeg) : p.jpeg
    form.append(`image:${p.id}`, new Blob([data], { type: 'image/jpeg' }), `${p.id}.jpg`)
  }
  return new Request('https://app.test/api/analyze', { method: 'POST', body: form })
}
