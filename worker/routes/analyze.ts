// POST /api/analyze: validates the request, then asks the active provider.
//
// Demo mode: JSON with photo ids and sizes only (no images).
// Live mode: multipart form with the same JSON plus one resized JPEG per photo.
// Limits below stop unexpectedly large (and expensive) requests before any AI call.
import { ANALYZE_MAX_PHOTOS, ANALYZE_META_FIELD, analyzeImageField } from '../../shared/analysis.ts'
import type { AnalyzeErrorCode, AnalyzeRequestPhoto, AnalyzeResponse } from '../../shared/analysis.ts'
import {
  ANALYSIS_BATCH_SIZE,
  ANALYSIS_MAX_IMAGE_BYTES,
  ANALYSIS_MAX_IMAGE_EDGE,
  ANALYSIS_MAX_INPUT_TOKENS,
  ANALYSIS_MAX_REQUEST_COST_USD,
  estimateAnalysis,
  isModelId,
} from '../../shared/pricing.ts'
import { ProviderError } from '../ai/provider.ts'
import type { AnalysisProvider, AnalyzeInputPhoto } from '../ai/provider.ts'
import { json } from '../http.ts'
import { isJpeg, readJpegSize } from '../jpeg.ts'

const MAX_DEMO_BODY_BYTES = 64 * 1024
/** 10 photos x 2 MB, plus form overhead. */
const MAX_LIVE_BODY_BYTES = ANALYSIS_BATCH_SIZE * ANALYSIS_MAX_IMAGE_BYTES + 256 * 1024
const ID_RE = /^[A-Za-z0-9-]{1,64}$/

const fail = (status: number, code: AnalyzeErrorCode, error: string, headers: Record<string, string> = {}) =>
  json({ ok: false, code, error }, status, headers)

export function parseAnalyzeRequest(body: unknown, maxPhotos = ANALYZE_MAX_PHOTOS): AnalyzeRequestPhoto[] | string {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { photos?: unknown }).photos))
    return 'Expected { photos: [...] }.'
  const photos = (body as { photos: unknown[] }).photos
  if (photos.length === 0) return 'No photos to analyze.'
  if (photos.length > maxPhotos) return `At most ${maxPhotos} photos per request.`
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

async function readDemo(request: Request): Promise<AnalyzeInputPhoto[] | Response> {
  const type = request.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) {
    return type.includes('multipart/form-data')
      ? fail(409, 'mode-mismatch', 'The server is in demo mode and doesn’t accept photos. Reload the page.')
      : fail(415, 'invalid', 'Expected JSON.')
  }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_DEMO_BODY_BYTES) return fail(413, 'too-large', 'Request too large.')
  const raw = await request.text()
  if (raw.length > MAX_DEMO_BODY_BYTES) return fail(413, 'too-large', 'Request too large.')
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return fail(400, 'invalid', 'Invalid JSON.')
  }
  const parsed = parseAnalyzeRequest(body)
  return typeof parsed === 'string' ? fail(400, 'invalid', parsed) : parsed
}

async function readLive(request: Request): Promise<AnalyzeInputPhoto[] | Response> {
  const type = request.headers.get('content-type') ?? ''
  if (!type.includes('multipart/form-data')) {
    return type.includes('application/json')
      ? fail(409, 'mode-mismatch', 'The server now uses AI analysis and needs the photos. Reload the page.')
      : fail(415, 'invalid', 'Expected multipart form data.')
  }
  const tooLarge = () => fail(413, 'too-large', `Too much data. Send at most ${ANALYSIS_BATCH_SIZE} photos per request.`)
  if (Number(request.headers.get('content-length') ?? '0') > MAX_LIVE_BODY_BYTES) return tooLarge()
  // Measure the real body too: Content-Length can be missing.
  const raw = await request.arrayBuffer()
  if (raw.byteLength > MAX_LIVE_BODY_BYTES) return tooLarge()

  let form: FormData
  try {
    form = await new Response(raw, { headers: { 'content-type': type } }).formData()
  } catch {
    return fail(400, 'invalid', 'Invalid form data.')
  }
  const metaRaw = form.get(ANALYZE_META_FIELD)
  if (typeof metaRaw !== 'string' || metaRaw.length > MAX_DEMO_BODY_BYTES) return fail(400, 'invalid', 'Missing photo list.')
  let meta: unknown
  try {
    meta = JSON.parse(metaRaw)
  } catch {
    return fail(400, 'invalid', 'Invalid photo list.')
  }
  const parsed = parseAnalyzeRequest(meta, ANALYSIS_BATCH_SIZE)
  if (typeof parsed === 'string') return fail(400, 'invalid', parsed)

  const photos: AnalyzeInputPhoto[] = []
  for (const p of parsed) {
    const file = form.get(analyzeImageField(p.id))
    if (!file || typeof file === 'string') return fail(400, 'invalid', 'A photo is missing its image.')
    if (file.size > ANALYSIS_MAX_IMAGE_BYTES) return fail(413, 'too-large', 'A photo copy is larger than expected.')
    const jpeg = new Uint8Array(await file.arrayBuffer())
    if (!isJpeg(jpeg)) return fail(400, 'invalid', 'Photos must be sent as JPEG copies.')
    const size = readJpegSize(jpeg)
    if (!size) return fail(400, 'invalid', 'A photo copy couldn’t be read.')
    if (Math.max(size.width, size.height) > ANALYSIS_MAX_IMAGE_EDGE)
      return fail(413, 'too-large', `Photo copies must be at most ${ANALYSIS_MAX_IMAGE_EDGE} px on the long edge.`)
    // Real pixel size, not the size the browser reported.
    photos.push({ id: p.id, width: size.width, height: size.height, jpeg })
  }
  return photos
}

export async function handleAnalyze(request: Request, provider: AnalysisProvider): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'invalid', 'Use POST.', { allow: 'POST' })

  const photos = provider.mode === 'live' ? await readLive(request) : await readDemo(request)
  if (photos instanceof Response) return photos

  if (provider.mode === 'live') {
    if (!isModelId(provider.model)) return fail(500, 'ai-error', 'The server’s AI model isn’t configured correctly.')
    const est = estimateAnalysis(provider.model, photos, photos.length)
    if (est.inputTokens > ANALYSIS_MAX_INPUT_TOKENS || est.maxUsd > ANALYSIS_MAX_REQUEST_COST_USD) {
      return fail(413, 'too-large', 'This request would be larger than the server allows. Send fewer photos at once.')
    }
  }

  try {
    const outcome = await provider.analyze(photos)
    const response: AnalyzeResponse = { mode: provider.mode, ...outcome }
    return json(response)
  } catch (err) {
    if (err instanceof ProviderError) return fail(err.status, err.code, err.message)
    console.error(JSON.stringify({ event: 'analyze-error', kind: 'unexpected' }))
    return fail(500, 'ai-error', 'Something went wrong on the server.')
  }
}
