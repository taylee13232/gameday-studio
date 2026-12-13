// Checks the shipped on-device prompts against real photos, without the model:
// the fixture holds CLIP image embeddings of public, freely licensed sports
// photos (numbers only, no images), computed with the same 4-bit model the
// browser runs.
import { describe, expect, it } from 'vitest'
import { classifyEmbedding, labelOf } from './classify.ts'
import type { PromptSets } from './classify.ts'
import prompts from './clipPrompts.json'
import fixture from './fixtures/clipEmbeddings.json'

const P = prompts as PromptSets

describe('on-device prompts on real photos', () => {
  it.each(fixture.photos.map((p) => [p.description, p] as const))('%s', (_name, photo) => {
    expect(classifyEmbedding(photo.embedding, P).category).toBe(photo.expected)
  })

  it('keeps crowd and atmosphere photos out of Other (the reported mistake)', () => {
    const fixed = fixture.photos.filter((p) => p.expected === 'crowd' && p.previously === 'other')
    expect(fixed.length).toBeGreaterThanOrEqual(3)
    for (const p of fixed) expect(classifyEmbedding(p.embedding, P).category).toBe('crowd')
  })

  it('still files real Other photos (details, travel) under Other', () => {
    const others = fixture.photos.filter((p) => p.expected === 'other')
    expect(others.length).toBeGreaterThanOrEqual(2)
    for (const p of others) expect(classifyEmbedding(p.embedding, P).category).toBe('other')
  })
})

describe('more than one prototype per group', () => {
  // 2-dimensional stand-ins: "crowd" points one way, "crowd#venue" another.
  const sets: PromptSets = {
    model: 'test',
    revision: 'test',
    sets: {
      category: { crowd: [1, 0], 'crowd#venue': [0, 1], other: [0.6, 0.8], 'game-action': [-1, 0], celebration: [0, -1], coaching: [-0.7, -0.7], bench: [-0.7, 0.7] },
      shotType: { wide: [1, 0] },
      setting: { stands: [1, 0] },
      groupSize: { many: [1, 0] },
    },
  }

  it('maps a prototype key to its group', () => {
    expect(labelOf('crowd#venue')).toBe('crowd')
    expect(labelOf('crowd')).toBe('crowd')
  })

  it('scores each prototype on its own and returns the group, never the key', () => {
    expect(classifyEmbedding([0, 1], sets).category).toBe('crowd')
    expect(classifyEmbedding([1, 0], sets).category).toBe('crowd')
    // Halfway between the two crowd prototypes, "other" is closer than either.
    expect(classifyEmbedding([0.6, 0.8], sets).category).toBe('other')
  })

  it('measures the margin against the next group, not another prototype of the same group', () => {
    const r = classifyEmbedding([0.2, 1], sets)
    expect(r.category).toBe('crowd')
    const n = Math.hypot(0.2, 1)
    expect(r.margin).toBeCloseTo((1 - (0.6 * 0.2 + 0.8 * 1)) / n, 5)
  })
})
