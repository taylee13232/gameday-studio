import { describe, expect, it } from 'vitest'
import type { PhotoAnalysis, VisualAttributes } from '../../../shared/analysis.ts'
import { categoryStrategy, orientationOf } from './strategy.ts'
import type { GroupablePhoto } from './strategy.ts'

function p(id: string, order: number, category: string, attrs: Partial<VisualAttributes> = {}, w = 1200, h = 800): GroupablePhoto {
  const analysis = {
    photoId: id,
    category,
    description: '',
    attributes: { shotType: 'wide', setting: 'playing-area', groupSize: 'few', action: '', ...attrs },
    source: 'demo',
  } as PhotoAnalysis
  return { id, order, width: w, height: h, analysis }
}

const byId = (groups: ReturnType<typeof categoryStrategy.group>) => Object.fromEntries(groups.map((g) => [g.id, g.photoIds]))

describe('categoryStrategy', () => {
  it('always returns every category, in a fixed order, even when empty', () => {
    const groups = categoryStrategy.group([], {})
    expect(groups.map((g) => g.id)).toEqual(['game-action', 'celebration', 'coaching', 'bench', 'crowd', 'other'])
    expect(groups.every((g) => g.photoIds.length === 0)).toBe(true)
  })

  it('places each photo in its category; user moves win; bad values fall back to Other', () => {
    const photos = [p('a', 0, 'game-action'), p('b', 1, 'crowd'), p('c', 2, 'celebration'), p('d', 3, 'not-a-category')]
    const g = byId(categoryStrategy.group(photos, { a: 'bench', c: 'bogus' }))
    expect(g['bench']).toEqual(['a'])
    expect(g['crowd']).toEqual(['b'])
    expect(g['celebration']).toEqual(['c'])
    expect(g['other']).toEqual(['d'])
    expect(g['game-action']).toEqual([])
  })

  it('puts visually similar photos side by side, then keeps upload order', () => {
    const photos = [
      p('wide1', 0, 'game-action', { shotType: 'wide' }),
      p('close1', 1, 'game-action', { shotType: 'close-up' }),
      p('wide2', 2, 'game-action', { shotType: 'wide' }),
      p('stands', 3, 'game-action', { setting: 'stands' }),
      p('close2', 4, 'game-action', { shotType: 'close-up' }),
      p('wideTall', 5, 'game-action', { shotType: 'wide' }, 800, 1200),
    ]
    expect(byId(categoryStrategy.group(photos, {}))['game-action']).toEqual(['wide1', 'wide2', 'wideTall', 'close1', 'close2', 'stands'])
  })

  it('classifies orientation', () => {
    expect(orientationOf(1200, 800)).toBe('landscape')
    expect(orientationOf(800, 1200)).toBe('portrait')
    expect(orientationOf(1000, 1000)).toBe('square')
  })
})
