// Turns a CLIP image embedding into a category and visual attributes by comparing
// it with precomputed text embeddings (see scripts/clip-prompts.mjs). Pure
// functions, so they can be tested without the model.
import { CATEGORIES, CATEGORY_IDS, GROUP_SIZES, SETTINGS, SHOT_TYPES } from '../../../shared/analysis.ts'
import type { CategoryId, GroupSize, PhotoAnalysis, Setting, ShotType } from '../../../shared/analysis.ts'

export interface PromptSets {
  model: string
  revision: string
  sets: Record<'category' | 'shotType' | 'setting' | 'groupSize', Record<string, number[]>>
}

export interface DeviceResult {
  category: CategoryId
  /** Similarity margin between the best and second-best category (0 = a tie). */
  margin: number
  shotType: ShotType
  setting: Setting
  groupSize: GroupSize
}

export function normalize(v: ArrayLike<number>): number[] {
  let n = 0
  for (let i = 0; i < v.length; i++) n += v[i] * v[i]
  n = Math.sqrt(n) || 1
  return Array.from(v, (x) => x / n)
}

const dot = (a: number[], b: number[]) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

/**
 * A label can have more than one prototype: "crowd" (fans) and "crowd#venue"
 * (the venue and atmosphere) both mean crowd. One averaged vector would blur the
 * two, so each is scored on its own and the label takes its best score.
 */
export const labelOf = (key: string) => key.split('#')[0]

function best<T extends string>(embed: number[], set: Record<string, number[]>, allowed: readonly T[]): { label: T; margin: number } {
  const scores = new Map<T, number>()
  for (const [key, vec] of Object.entries(set)) {
    const label = labelOf(key) as T
    if (!allowed.includes(label)) continue
    const s = dot(embed, vec)
    if (s > (scores.get(label) ?? -Infinity)) scores.set(label, s)
  }
  const scored = [...scores].sort((a, b) => b[1] - a[1])
  if (scored.length === 0) throw new Error('No prompts for this set.')
  return { label: scored[0][0], margin: scored.length > 1 ? scored[0][1] - scored[1][1] : 1 }
}

export function classifyEmbedding(embedding: ArrayLike<number>, prompts: PromptSets): DeviceResult {
  const e = normalize(embedding)
  const cat = best(e, prompts.sets.category, CATEGORY_IDS)
  return {
    category: cat.label,
    margin: cat.margin,
    shotType: best(e, prompts.sets.shotType, SHOT_TYPES).label,
    setting: best(e, prompts.sets.setting, SETTINGS).label,
    groupSize: best(e, prompts.sets.groupSize, GROUP_SIZES).label,
  }
}

export const DEVICE_DESCRIPTION = 'On-device estimate from the image only. No description is written in this mode.'

export function toDeviceAnalysis(photoId: string, r: DeviceResult): PhotoAnalysis {
  return {
    photoId,
    category: r.category,
    description: DEVICE_DESCRIPTION,
    attributes: { shotType: r.shotType, setting: r.setting, groupSize: r.groupSize, action: '' },
    source: 'device',
  }
}

export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label])) as Record<CategoryId, string>
