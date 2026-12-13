// Claude model prices and the cost math for photo analysis.
// Shared by the Worker (actual cost from reported token counts) and the app
// (estimates shown before anything is sent).
//
// Verified 2026-12-12 against https://platform.claude.com/docs/en/about-claude/pricing
// Image tokens: https://platform.claude.com/docs/en/build-with-claude/vision
// Re-check these pages before relying on the numbers; prices can change.

export const PRICES_VERIFIED_ON = '2026-12-12'
export const PRICING_URL = 'https://platform.claude.com/docs/en/about-claude/pricing'

export interface ModelPricing {
  id: string
  label: string
  /** USD per million input tokens. */
  inputPerMTok: number
  /** USD per million output tokens. */
  outputPerMTok: number
  /** Prompts with more input tokens than this use the long-prompt rates. */
  longPromptThreshold?: number
  longInputPerMTok?: number
  longOutputPerMTok?: number
}

export const MODEL_PRICING = {
  'claude-haiku-5-5': {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    longPromptThreshold: 100_000,
    longInputPerMTok: 0.5,
    longOutputPerMTok: 2.5,
  },
  'claude-sonnet-5-5': { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', inputPerMTok: 2, outputPerMTok: 10 },
  'claude-opus-5-5': { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', inputPerMTok: 4, outputPerMTok: 20 },
} satisfies Record<string, ModelPricing>

export type ModelId = keyof typeof MODEL_PRICING

/** The analysis model. Others are listed for the later model comparison only. */
export const DEFAULT_ANALYSIS_MODEL: ModelId = 'claude-haiku-5-5'

export function isModelId(id: unknown): id is ModelId {
  return typeof id === 'string' && Object.hasOwn(MODEL_PRICING, id)
}

/** USD cost of one request, from its token counts. Each request is priced on its own. */
export function requestCostUsd(model: ModelId, inputTokens: number, outputTokens: number): number {
  const p: ModelPricing = MODEL_PRICING[model]
  const long = p.longPromptThreshold !== undefined && inputTokens > p.longPromptThreshold
  const inRate = long ? (p.longInputPerMTok ?? p.inputPerMTok) : p.inputPerMTok
  const outRate = long ? (p.longOutputPerMTok ?? p.outputPerMTok) : p.outputPerMTok
  return (inputTokens * inRate + outputTokens * outRate) / 1_000_000
}

/** Visual tokens for one image: ceil(w/28) x ceil(h/28). */
export function imageTokens(width: number, height: number): number {
  return Math.ceil(width / 28) * Math.ceil(height / 28)
}

// ---- Analysis request budget -------------------------------------------------

/** Photos per request to Claude. Keeps every request far below 100K input tokens. */
export const ANALYSIS_BATCH_SIZE = 10
/** Longest image edge the server accepts. The app sends copies of at most 1200 px. */
export const ANALYSIS_MAX_IMAGE_EDGE = 1600
/** Largest image file the server accepts (the app's copies are usually 150–400 KB). */
export const ANALYSIS_MAX_IMAGE_BYTES = 2 * 1024 * 1024
/** Server refuses a request whose estimated input is above this. */
export const ANALYSIS_MAX_INPUT_TOKENS = 60_000
/** Server refuses a request whose worst-case cost is above this. */
export const ANALYSIS_MAX_REQUEST_COST_USD = 0.05

/** Instructions + output schema + labels, counted generously (a test checks this stays above the real size). */
export const ANALYSIS_REQUEST_OVERHEAD_TOKENS = 2000
export const ANALYSIS_PER_PHOTO_TEXT_TOKENS = 20
/** Typical answer length per photo (JSON entry, plus a little thinking at low effort). */
export const ANALYSIS_TYPICAL_OUTPUT_TOKENS_PER_PHOTO = 150

/** Output cap for one request: a hard ceiling on what the answer can cost. */
export function analysisMaxOutputTokens(photoCount: number): number {
  return 1000 + 400 * photoCount
}

export interface CostEstimate {
  photos: number
  requests: number
  inputTokens: number
  typicalOutputTokens: number
  maxOutputTokens: number
  /** Expected cost. */
  typicalUsd: number
  /** Ceiling: every request uses its full output cap. */
  maxUsd: number
}

/** Estimate for analyzing photos with the given sizes (the copies that would be sent). */
export function estimateAnalysis(model: ModelId, sizes: { width: number; height: number }[], batchSize = ANALYSIS_BATCH_SIZE): CostEstimate {
  const est: CostEstimate = { photos: sizes.length, requests: 0, inputTokens: 0, typicalOutputTokens: 0, maxOutputTokens: 0, typicalUsd: 0, maxUsd: 0 }
  for (let i = 0; i < sizes.length; i += batchSize) {
    const batch = sizes.slice(i, i + batchSize)
    const input =
      ANALYSIS_REQUEST_OVERHEAD_TOKENS +
      batch.reduce((n, s) => n + imageTokens(s.width, s.height) + ANALYSIS_PER_PHOTO_TEXT_TOKENS, 0)
    const typicalOut = ANALYSIS_TYPICAL_OUTPUT_TOKENS_PER_PHOTO * batch.length
    const maxOut = analysisMaxOutputTokens(batch.length)
    est.requests++
    est.inputTokens += input
    est.typicalOutputTokens += typicalOut
    est.maxOutputTokens += maxOut
    est.typicalUsd += requestCostUsd(model, input, typicalOut)
    est.maxUsd += requestCostUsd(model, input, maxOut)
  }
  return est
}

/** A typical photo copy sent for analysis: a 4:3 photo resized to 1200 px. */
export const TYPICAL_ANALYSIS_SIZE = { width: 1200, height: 900 }

export function formatUsd(usd: number): string {
  if (usd === 0) return '$0.00'
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  if (usd < 1) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

// ---- Captions (text only) -------------------------------------------------------

/** Instructions, schema, facts and descriptions, counted generously. */
export const CAPTION_INPUT_TOKENS = 2500
export const CAPTION_TYPICAL_OUTPUT_TOKENS = 600
/** Must match the Worker's output cap for caption requests. */
export const CAPTION_MAX_OUTPUT_TOKENS = 1500

export function estimateCaptions(model: ModelId, groups: number): { typicalUsd: number; maxUsd: number } {
  return {
    typicalUsd: groups * requestCostUsd(model, CAPTION_INPUT_TOKENS, CAPTION_TYPICAL_OUTPUT_TOKENS),
    maxUsd: groups * requestCostUsd(model, CAPTION_INPUT_TOKENS, CAPTION_MAX_OUTPUT_TOKENS),
  }
}
