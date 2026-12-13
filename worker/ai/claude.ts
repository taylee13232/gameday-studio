// LIVE provider: Claude analyzes resized photo copies and sorts them into groups.
// Runs only on the server. The API key never leaves the Worker.
//
// Privacy: Claude is told to describe what is happening, never who. Its text is
// also filtered here for jersey numbers before it reaches the app.
import Anthropic from '@anthropic-ai/sdk'
import { CATEGORIES, CATEGORY_IDS, GROUP_SIZES, SETTINGS, SHOT_TYPES } from '../../shared/analysis.ts'
import type { PhotoAnalysis } from '../../shared/analysis.ts'
import { analysisMaxOutputTokens, requestCostUsd } from '../../shared/pricing.ts'
import type { ModelId } from '../../shared/pricing.ts'
import { toBase64 } from '../jpeg.ts'
import { ProviderError } from './provider.ts'
import type { AnalysisProvider, AnalyzeInputPhoto, AnalyzeOutcome } from './provider.ts'

export const SYSTEM_PROMPT = `You sort sports photos for an athletic communications staff. They will write social media captions for each group of similar photos.

For each photo, decide:
- category, exactly one of:
${CATEGORIES.map((c) => `  - ${c.id}: ${c.description}`).join('\n')}
  Use game-action only when live play is the focus. Use bench for teammates watching or reacting from the bench or sideline. Use crowd for fans, bands, spirit squads, mascots, the venue, or atmosphere shots. Use other for warm-ups, posed photos, details, travel, or anything unclear.
- shotType: wide (the whole scene or a large part of the playing area), medium (one or a few people, roughly waist-up to full body), close-up (a face, hands, ball, or small detail fills the frame).
- setting: playing-area, sideline, bench, stands, or other.
- groupSize: how many people are the main subject: one, few (2 to 5), or many (6 or more).
- action: 2 to 6 words naming what is happening, such as "layup attempt", "team huddle", or "student section cheering".
- description: one plain sentence of at most 25 words describing what is visible.

Privacy rules. Always follow these:
- Describe what is happening, never who. Do not name anyone or guess who anyone is, even if you think you recognize them.
- Do not mention jersey numbers, names on uniforms, or facial features. Refer to people by role, such as "a player", "a coach", or "fans".
- Do not guess the score, the result, team names, or statistics. Do not copy text from signs or scoreboards.

Each photo is labeled with a reference such as p1 just before the image. Return exactly one entry for every photo, using those references.`

/** JSON schema for the answer. The ref enum lists exactly the photos sent. */
export function answerSchema(refs: string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['photos'],
    properties: {
      photos: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref', 'category', 'shotType', 'setting', 'groupSize', 'action', 'description'],
          properties: {
            ref: { type: 'string', enum: refs },
            category: { type: 'string', enum: CATEGORY_IDS },
            shotType: { type: 'string', enum: [...SHOT_TYPES] },
            setting: { type: 'string', enum: [...SETTINGS] },
            groupSize: { type: 'string', enum: [...GROUP_SIZES] },
            action: { type: 'string', description: '2 to 6 words. Never a name or jersey number.' },
            description: { type: 'string', description: 'One sentence, at most 25 words. Never a name or jersey number.' },
          },
        },
      },
    },
  }
}

const JERSEY_PATTERNS = [
  /\s*(?:#|№)\s*\d{1,3}\b/g,
  /\s*\b(?:no\.|number|jersey|wearing)\s*#?\s*\d{1,3}\b/gi,
  /\s*\bin\s+(?:the\s+)?\d{1,3}\s+jersey\b/gi,
]

/** Removes jersey-number mentions and trims length. Names can't be detected reliably; the prompt forbids them. */
export function cleanText(text: string, maxChars: number): string {
  let out = text
  for (const re of JERSEY_PATTERNS) out = out.replace(re, '')
  out = out.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim()
  return out.length > maxChars ? `${out.slice(0, maxChars - 1).trimEnd()}…` : out
}

const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v)

/** Turns Claude's JSON answer into analyses; anything missing or invalid is reported as failed. */
export function readAnswer(text: string, photos: AnalyzeInputPhoto[], refs: string[]): Omit<AnalyzeOutcome, 'usage'> {
  const byRef = new Map(refs.map((r, i) => [r, photos[i]]))
  const results = new Map<string, PhotoAnalysis>()
  let entries: unknown[] = []
  try {
    const parsed = JSON.parse(text) as { photos?: unknown }
    if (Array.isArray(parsed.photos)) entries = parsed.photos
  } catch {
    entries = []
  }
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue
    const x = e as Record<string, unknown>
    const photo = typeof x.ref === 'string' ? byRef.get(x.ref) : undefined
    if (!photo || results.has(photo.id)) continue
    if (!has(CATEGORY_IDS, x.category) || !has(SHOT_TYPES, x.shotType) || !has(SETTINGS, x.setting) || !has(GROUP_SIZES, x.groupSize)) continue
    results.set(photo.id, {
      photoId: photo.id,
      category: x.category,
      description: cleanText(typeof x.description === 'string' ? x.description : '', 220),
      attributes: {
        shotType: x.shotType,
        setting: x.setting,
        groupSize: x.groupSize,
        action: cleanText(typeof x.action === 'string' ? x.action : '', 60),
      },
      source: 'ai',
    })
  }
  return {
    results: photos.flatMap((p) => results.get(p.id) ?? []),
    failed: photos.filter((p) => !results.has(p.id)).map((p) => ({ id: p.id, reason: 'The AI didn’t return a usable answer for this photo.' })),
  }
}

export interface ClaudeProviderOptions {
  apiKey: string
  model: ModelId
  /** Local testing only: a mock of the Anthropic API. */
  baseURL?: string
  fetch?: typeof fetch
  /** Automatic retries for busy/temporary errors (default 2). */
  maxRetries?: number
}

export function createClaudeProvider(opts: ClaudeProviderOptions): AnalysisProvider {
  const client = new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL,
    fetch: opts.fetch,
    maxRetries: opts.maxRetries ?? 2,
    timeout: 90_000,
  })

  return {
    mode: 'live',
    model: opts.model,
    async analyze(photos) {
      const refs = photos.map((_, i) => `p${i + 1}`)
      const content: Anthropic.ContentBlockParam[] = []
      photos.forEach((p, i) => {
        if (!p.jpeg) throw new ProviderError(400, 'invalid', 'Missing image data.')
        content.push({ type: 'text', text: `Photo ${refs[i]}:` })
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: toBase64(p.jpeg) } })
      })
      content.push({ type: 'text', text: `Analyze all ${photos.length} photos (${refs.join(', ')}).` })

      let message: Anthropic.Message
      try {
        message = await client.messages.create({
          model: opts.model,
          max_tokens: analysisMaxOutputTokens(photos.length),
          system: SYSTEM_PROMPT,
          output_config: { effort: 'low', format: { type: 'json_schema', schema: answerSchema(refs) } },
          messages: [{ role: 'user', content }],
        })
      } catch (err) {
        throw toProviderError(err)
      }

      const u = message.usage
      const inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
      const usage = { model: opts.model, inputTokens, outputTokens: u.output_tokens, costUsd: requestCostUsd(opts.model, inputTokens, u.output_tokens) }
      // Counts only: never log image data or Claude's text.
      console.log(JSON.stringify({ event: 'analyze', model: opts.model, photos: photos.length, stop: message.stop_reason, inputTokens, outputTokens: u.output_tokens }))

      if (message.stop_reason === 'refusal') {
        return { results: [], failed: photos.map((p) => ({ id: p.id, reason: 'The AI declined to analyze these photos.' })), usage }
      }
      const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      return { ...readAnswer(text, photos, refs), usage }
    },
  }
}

export function toProviderError(err: unknown): ProviderError {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError(502, 'ai-auth', 'The AI service didn’t accept the server’s API key. Check the key in the server settings.')
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new ProviderError(429, 'ai-busy', 'The AI service is busy or a usage limit was reached. Wait a minute and try again.')
  }
  if (err instanceof Anthropic.BadRequestError) {
    console.error(JSON.stringify({ event: 'analyze-error', status: 400, message: err.message.slice(0, 300) }))
    return new ProviderError(
      502,
      'ai-rejected',
      'The AI service rejected the request. If the account is out of credits or over its spending limit, that has to be fixed in the Claude Console.',
    )
  }
  if (err instanceof Anthropic.APIError) {
    console.error(JSON.stringify({ event: 'analyze-error', status: err.status ?? null }))
    return new ProviderError(502, 'ai-error', 'The AI service had a problem. Try again in a moment.')
  }
  console.error(JSON.stringify({ event: 'analyze-error', status: null }))
  return new ProviderError(502, 'ai-error', 'Couldn’t reach the AI service. Try again in a moment.')
}
