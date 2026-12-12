// POST /api/analyze: validates the request, then asks the active provider.
import { ANALYZE_MAX_PHOTOS } from '../../shared/analysis.ts'
import type { AnalyzeRequestPhoto, AnalyzeResponse } from '../../shared/analysis.ts'
import type { AnalysisProvider } from '../ai/provider.ts'
import { json } from '../http.ts'

const MAX_BODY_BYTES = 64 * 1024 // demo requests carry ids and sizes only
const ID_RE = /^[A-Za-z0-9-]{1,64}$/

export function parseAnalyzeRequest(body: unknown): AnalyzeRequestPhoto[] | string {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { photos?: unknown }).photos))
    return 'Expected { photos: [...] }.'
  const photos = (body as { photos: unknown[] }).photos
  if (photos.length === 0) return 'No photos to analyze.'
  if (photos.length > ANALYZE_MAX_PHOTOS) return `At most ${ANALYZE_MAX_PHOTOS} photos per request.`
  const seen = new Set<string>()
  const out: AnalyzeRequestPhoto[] = []
  for (const p of photos) {
    if (!p || typeof p !== 'object') return 'Each photo must be an object.'
    const { id, width, height } = p as Record<string, unknown>
    if (typeof id !== 'string' || !ID_RE.test(id)) return 'Invalid photo id.'
    if (seen.has(id)) return 'Duplicate photo id.'
    const okDim = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 20000
    if (!okDim(width) || !okDim(height)) return 'Invalid photo dimensions.'
    seen.add(id)
    out.push({ id, width: width as number, height: height as number })
  }
  return out
}

export async function handleAnalyze(request: Request, provider: AnalysisProvider): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405, { allow: 'POST' })
  if (!(request.headers.get('content-type') ?? '').includes('application/json'))
    return json({ ok: false, error: 'Expected JSON.' }, 415)
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) return json({ ok: false, error: 'Request too large.' }, 413)

  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: 'Request too large.' }, 413)
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ ok: false, error: 'Invalid JSON.' }, 400)
  }
  const parsed = parseAnalyzeRequest(body)
  if (typeof parsed === 'string') return json({ ok: false, error: parsed }, 400)

  const results = await provider.analyze(parsed)
  const response: AnalyzeResponse = { mode: provider.mode, results }
  return json(response)
}
