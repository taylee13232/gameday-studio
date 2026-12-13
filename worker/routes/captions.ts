// POST /api/captions: writes caption options for one photo group.
// Accepts only the game facts and (in AI mode) text descriptions. No images.
import { CATEGORY_IDS } from '../../shared/analysis.ts'
import type { CategoryId } from '../../shared/analysis.ts'
import type { CaptionFacts, CaptionsRequest, CaptionsResponse } from '../../shared/captions.ts'
import type { GameStatus, HomeAway, PlatformId } from '../../shared/types.ts'
import { ProviderError } from '../ai/provider.ts'
import type { CaptionProvider } from '../captions/provider.ts'
import { json } from '../http.ts'

const MAX_BODY_BYTES = 32 * 1024
const PLATFORM_IDS: PlatformId[] = ['instagram', 'x', 'facebook', 'linkedin', 'tiktok', 'threads']
const STATUSES: GameStatus[] = ['upcoming', 'in-progress', 'final']
const HOME_AWAY: HomeAway[] = ['home', 'away', 'neutral']

const fail = (status: number, error: string, code = 'invalid', headers: Record<string, string> = {}) =>
  json({ ok: false, code, error }, status, headers)

function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length <= max ? v.trim() : null
}

export function parseCaptionsRequest(body: unknown): CaptionsRequest | string {
  if (!body || typeof body !== 'object') return 'Expected JSON.'
  const { facts, group, variant } = body as Record<string, unknown>
  if (!facts || typeof facts !== 'object' || !group || typeof group !== 'object') return 'Expected facts and group.'
  const f = facts as Record<string, unknown>
  const lim: [keyof CaptionFacts, number][] = [
    ['sport', 80],
    ['team', 80],
    ['opponent', 80],
    ['dateLabel', 60],
    ['dateShort', 20],
    ['weekday', 20],
    ['timeLabel', 20],
    ['venue', 120],
    ['occasion', 80],
    ['notes', 1000],
  ]
  const out: Partial<CaptionFacts> = {}
  for (const [key, max] of lim) {
    const v = str(f[key], max)
    if (v === null) return `Invalid ${key}.`
    ;(out as Record<string, unknown>)[key] = v
  }
  if (!out.team || !out.opponent) return 'Team and opponent are required.'
  if (!HOME_AWAY.includes(f.homeAway as HomeAway)) return 'Invalid homeAway.'
  if (!STATUSES.includes(f.status as GameStatus)) return 'Invalid status.'
  if (f.platform !== '' && !PLATFORM_IDS.includes(f.platform as PlatformId)) return 'Invalid platform.'
  for (const k of ['teamScore', 'opponentScore'] as const) {
    if (typeof f[k] !== 'string' || !/^\d{0,3}$/.test(f[k] as string)) return `Invalid ${k}.`
  }
  if (typeof f.teamHandle !== 'string' || !/^[A-Za-z0-9_.]{0,30}$/.test(f.teamHandle)) return 'Invalid teamHandle.'
  if (!Array.isArray(f.hashtags) || f.hashtags.length > 30 || !f.hashtags.every((h) => typeof h === 'string' && /^#?[\p{L}\p{N}_]{1,60}$/u.test(h)))
    return 'Invalid hashtags.'

  const g = group as Record<string, unknown>
  if (!CATEGORY_IDS.includes(g.groupId as CategoryId)) return 'Invalid group.'
  if (!Number.isInteger(g.photoCount) || (g.photoCount as number) < 1 || (g.photoCount as number) > 200) return 'Invalid photoCount.'
  if (!Array.isArray(g.descriptions) || g.descriptions.length > 12 || !g.descriptions.every((d) => typeof d === 'string' && d.length <= 240))
    return 'Invalid descriptions.'
  if (variant !== undefined && (!Number.isInteger(variant) || (variant as number) < 0 || (variant as number) > 1000)) return 'Invalid variant.'

  return {
    facts: {
      ...(out as CaptionFacts),
      homeAway: f.homeAway as HomeAway,
      status: f.status as GameStatus,
      platform: f.platform as PlatformId | '',
      teamScore: f.teamScore as string,
      opponentScore: f.opponentScore as string,
      teamHandle: f.teamHandle,
      hashtags: f.hashtags as string[],
    },
    group: { groupId: g.groupId as CategoryId, photoCount: g.photoCount as number, descriptions: g.descriptions as string[] },
    variant: variant as number | undefined,
  }
}

export async function handleCaptions(request: Request, provider: CaptionProvider): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'Use POST.', 'invalid', { allow: 'POST' })
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return fail(415, 'Expected JSON.')
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) return fail(413, 'Request too large.', 'too-large')
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return fail(413, 'Request too large.', 'too-large')
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return fail(400, 'Invalid JSON.')
  }
  const parsed = parseCaptionsRequest(body)
  if (typeof parsed === 'string') return fail(400, parsed)
  // Demo mode never uses photo descriptions (they would be placeholders).
  if (provider.mode === 'demo') parsed.group.descriptions = []
  try {
    const out = await provider.write(parsed)
    const response: CaptionsResponse = { mode: provider.mode, ...out }
    return json(response)
  } catch (err) {
    if (err instanceof ProviderError) return fail(err.status, err.message, err.code)
    console.error(JSON.stringify({ event: 'captions-error', kind: 'unexpected' }))
    return fail(500, 'Something went wrong on the server.', 'ai-error')
  }
}
