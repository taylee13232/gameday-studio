// Photo analysis: categories, attributes, and the /api/analyze contract.
// Shared by the browser app and the Worker.
//
// Privacy rule: analysis describes WHAT is happening in a photo (the kind of
// moment, the framing, the setting), never WHO is in it. No names, no jersey
// numbers used to tell people apart, no identity guesses.

export const CATEGORIES = [
  { id: 'game-action', label: 'Game action', description: 'Live play on the field or court.' },
  { id: 'celebration', label: 'Celebrations', description: 'Players or staff celebrating a moment.' },
  { id: 'coaching', label: 'Coaching moments', description: 'Coaches instructing, huddles, timeouts.' },
  { id: 'bench', label: 'Bench reactions', description: 'Teammates reacting from the bench or sideline.' },
  { id: 'crowd', label: 'Crowd & atmosphere', description: 'Fans, student sections, venue and atmosphere.' },
  { id: 'other', label: 'Other moments', description: 'Anything that doesn’t fit the groups above.' },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as CategoryId[]

export const SHOT_TYPES = ['wide', 'medium', 'close-up'] as const
export const SETTINGS = ['playing-area', 'sideline', 'bench', 'stands', 'other'] as const
export const GROUP_SIZES = ['one', 'few', 'many'] as const

export type ShotType = (typeof SHOT_TYPES)[number]
export type Setting = (typeof SETTINGS)[number]
export type GroupSize = (typeof GROUP_SIZES)[number]

export interface VisualAttributes {
  shotType: ShotType
  setting: Setting
  /** Roughly how many people are prominent: one, a few, or many. */
  groupSize: GroupSize
  /** Short neutral phrase for the action, e.g. "driving to the basket". */
  action: string
}

/** demo: placeholder rule (not AI). ai: Claude. device: CLIP running in the user's browser. */
export type AnalysisSource = 'demo' | 'ai' | 'device'

export interface PhotoAnalysis {
  photoId: string
  category: CategoryId
  /** One neutral sentence about the moment. Never identifies anyone. */
  description: string
  attributes: VisualAttributes
  source: AnalysisSource
}

/** Demo mode sends only these fields. Live mode also sends each resized photo. */
export interface AnalyzeRequestPhoto {
  id: string
  width: number
  height: number
}

export interface AnalyzeRequest {
  photos: AnalyzeRequestPhoto[]
}

/** What one live request cost, from the token counts Anthropic reported. */
export interface AnalysisUsage {
  model: string
  inputTokens: number
  outputTokens: number
  costUsd: number
}

export interface AnalyzeResponse {
  mode: 'demo' | 'live'
  results: PhotoAnalysis[]
  /** Photos that couldn't be analyzed in this request (they can be retried). */
  failed: { id: string; reason: string }[]
  /** Present for live requests. */
  usage?: AnalysisUsage
}

/** Live mode: the multipart field holding the JSON `AnalyzeRequest`, and each image's field name. */
export const ANALYZE_META_FIELD = 'meta'
export const analyzeImageField = (id: string) => `image:${id}`

/** Error codes the app reacts to. */
export type AnalyzeErrorCode = 'mode-mismatch' | 'invalid' | 'too-large' | 'ai-auth' | 'ai-busy' | 'ai-rejected' | 'ai-error' | 'access-denied' | 'rate-limited' | 'forbidden'

export const ANALYZE_MAX_PHOTOS = 200

export const SETTING_LABELS: Record<Setting, string> = {
  'playing-area': 'Playing area',
  sideline: 'Sideline',
  bench: 'Bench',
  stands: 'Stands',
  other: 'Other',
}
export const SHOT_LABELS: Record<ShotType, string> = { wide: 'Wide', medium: 'Medium', 'close-up': 'Close-up' }
