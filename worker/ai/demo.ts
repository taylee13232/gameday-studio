// DEMO provider: placeholder results, NOT AI. It never sees image data. It
// assigns categories and attributes from a hash of each photo's id, so results
// are stable for the same photo and spread across all groups for testing.
import { GROUP_SIZES, SETTINGS, SHOT_TYPES } from '../../shared/analysis.ts'
import type { AnalyzeRequestPhoto, CategoryId } from '../../shared/analysis.ts'
import { DEFAULT_ANALYSIS_MODEL } from '../../shared/pricing.ts'
import type { AnalysisProvider, AnalyzeOutcome } from './provider.ts'

// Roughly how often each category appears in demo results (weights sum to 100).
const WEIGHTS: [CategoryId, number][] = [
  ['game-action', 40],
  ['celebration', 15],
  ['coaching', 12],
  ['bench', 12],
  ['crowd', 13],
  ['other', 8],
]

/** FNV-1a 32-bit hash: small, fast, deterministic. */
export function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function pick<T>(items: readonly T[], seed: number): T {
  return items[seed % items.length]
}

function categoryFor(seed: number): CategoryId {
  let n = seed % 100
  for (const [id, w] of WEIGHTS) {
    if (n < w) return id
    n -= w
  }
  return 'other'
}

export const DEMO_DESCRIPTION = 'Demo placeholder. This is not an AI description of the photo.'

export const demoProvider: AnalysisProvider = {
  mode: 'demo',
  /** The model live mode would use; shown in cost estimates. Demo calls no model. */
  model: DEFAULT_ANALYSIS_MODEL,
  async analyze(photos: AnalyzeRequestPhoto[]): Promise<AnalyzeOutcome> {
    const results = photos.map((p) => {
      const h = hash(p.id)
      return {
        photoId: p.id,
        category: categoryFor(h),
        description: DEMO_DESCRIPTION,
        attributes: {
          shotType: pick(SHOT_TYPES, h >>> 8),
          setting: pick(SETTINGS, h >>> 12),
          groupSize: pick(GROUP_SIZES, h >>> 16),
          action: 'demo placeholder',
        },
        source: 'demo' as const,
      }
    })
    return { results, failed: [] }
  },
}
