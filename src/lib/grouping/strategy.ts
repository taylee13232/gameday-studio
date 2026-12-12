// Grouping strategies turn per-photo analysis into groups.
//
// v1 (categoryStrategy): one group per category; inside a group, photos with
// matching visual attributes are placed next to each other. Later strategies
// (see docs/PLAN.md: burst detection, sub-groups, embeddings) can implement the
// same interface without changing the Organize page.
import { CATEGORIES, GROUP_SIZES, SETTINGS, SHOT_TYPES } from '../../../shared/analysis.ts'
import type { PhotoAnalysis } from '../../../shared/analysis.ts'

export interface GroupablePhoto {
  id: string
  order: number
  width: number
  height: number
  analysis: PhotoAnalysis
}

export interface PhotoGroup {
  id: string
  label: string
  description: string
  photoIds: string[]
}

export interface GroupingStrategy {
  id: string
  label: string
  /** Every group a photo can be moved to, in display order. */
  groupIds: string[]
  group(photos: GroupablePhoto[], overrides: Record<string, string>): PhotoGroup[]
}

export type Orientation = 'landscape' | 'portrait' | 'square'
export function orientationOf(w: number, h: number): Orientation {
  const r = w / h
  return r > 1.1 ? 'landscape' : r < 0.9 ? 'portrait' : 'square'
}

/** Sort key that puts visually similar photos side by side. */
function similarityKey(p: GroupablePhoto): string {
  const a = p.analysis.attributes
  const idx = <T>(list: readonly T[], v: T) => String(Math.max(0, list.indexOf(v))).padStart(2, '0')
  const orient = { landscape: '0', portrait: '1', square: '2' }[orientationOf(p.width, p.height)]
  return [idx(SETTINGS, a.setting), idx(SHOT_TYPES, a.shotType), idx(GROUP_SIZES, a.groupSize), orient].join('|')
}

export const categoryStrategy: GroupingStrategy = {
  id: 'category-v1',
  label: 'Category + visual attributes',
  groupIds: CATEGORIES.map((c) => c.id),
  group(photos, overrides) {
    const valid = new Set<string>(this.groupIds)
    const buckets = new Map<string, GroupablePhoto[]>(CATEGORIES.map((c) => [c.id, []]))
    for (const p of photos) {
      const override = overrides[p.id]
      const target = override && valid.has(override) ? override : p.analysis.category
      buckets.get(valid.has(target) ? target : 'other')!.push(p)
    }
    return CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description,
      photoIds: buckets
        .get(c.id)!
        .sort((a, b) => similarityKey(a).localeCompare(similarityKey(b)) || a.order - b.order)
        .map((p) => p.id),
    }))
  },
}
