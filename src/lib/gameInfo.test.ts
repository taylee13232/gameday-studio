import { describe, expect, it } from 'vitest'
import type { GameInfo } from '../../shared/types.ts'
import {
  EMPTY_GAME,
  formatGameDate,
  hasAnyInput,
  isSetupComplete,
  parseLocalDate,
  sanitizeGame,
  setupChecklist,
  validateGame,
} from './gameInfo.ts'

const VALID: GameInfo = {
  ...EMPTY_GAME,
  sport: 'basketball',
  team: 'Westbrook Hawks',
  opponent: 'Lakeside Pioneers',
  date: '2026-12-12',
  platform: 'instagram',
}

describe('validateGame', () => {
  it('flags every required field on an empty game, but not optional ones', () => {
    const errors = validateGame(EMPTY_GAME)
    expect(Object.keys(errors).sort()).toEqual(['date', 'opponent', 'platform', 'sport', 'team'])
  })

  it('accepts a complete game', () => {
    expect(validateGame(VALID)).toEqual({})
    expect(isSetupComplete(VALID)).toBe(true)
  })

  it('requires a name when sport is "Other"', () => {
    expect(validateGame({ ...VALID, sport: 'other' }).sportOther).toBeDefined()
    expect(validateGame({ ...VALID, sport: 'other', sportOther: 'Beach Volleyball' })).toEqual({})
  })

  it('rejects the same team and opponent, ignoring case and spaces', () => {
    expect(validateGame({ ...VALID, opponent: '  westbrook hawks ' }).opponent).toMatch(/different/)
  })

  it('requires both scores only when the game is in progress or final', () => {
    expect(validateGame({ ...VALID, status: 'upcoming' })).toEqual({})
    const final = validateGame({ ...VALID, status: 'final' })
    expect(final.teamScore).toBeDefined()
    expect(final.opponentScore).toBeDefined()
    expect(validateGame({ ...VALID, status: 'final', teamScore: '72', opponentScore: '0' })).toEqual({})
  })

  it('validates hashtags and handles', () => {
    expect(validateGame({ ...VALID, hashtags: '#GameDay GoHawks, #Hawks_2026' })).toEqual({})
    expect(validateGame({ ...VALID, hashtags: '#Game-Day' }).hashtags).toMatch(/Game-Day/)
    expect(validateGame({ ...VALID, teamHandle: 'hawks.mbb_' })).toEqual({})
    expect(validateGame({ ...VALID, teamHandle: 'hawks mbb' }).teamHandle).toBeDefined()
  })
})

describe('dates', () => {
  it('parses dates as local calendar days (no time-zone shift)', () => {
    const d = parseLocalDate('2026-12-12')!
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 12])
    expect(formatGameDate('2026-12-12')).toContain('12')
  })

  it('rejects impossible dates', () => {
    expect(parseLocalDate('2026-02-30')).toBeNull()
    expect(parseLocalDate('2028-02-29')).not.toBeNull() // leap year
    expect(validateGame({ ...VALID, date: '2026-13-01' }).date).toBeDefined()
  })
})

describe('setupChecklist', () => {
  it('adds a Score item only when a score is needed', () => {
    expect(setupChecklist(VALID).map((i) => i.label)).not.toContain('Score')
    const items = setupChecklist({ ...VALID, status: 'final' })
    expect(items.find((i) => i.label === 'Score')?.done).toBe(false)
  })
})

describe('sanitizeGame (loading saved data)', () => {
  it('returns defaults for missing or corrupted data', () => {
    expect(sanitizeGame(undefined)).toEqual(EMPTY_GAME)
    expect(sanitizeGame('garbage')).toEqual(EMPTY_GAME)
  })

  it('drops invalid values and keeps valid ones', () => {
    const g = sanitizeGame({ ...VALID, platform: 'myspace', status: 'halftime', sport: 'quidditch', teamScore: '7a2', extra: 1 })
    expect(g.platform).toBe('')
    expect(g.status).toBe('upcoming')
    expect(g.sport).toBe('')
    expect(g.teamScore).toBe('72')
    expect(g.team).toBe('Westbrook Hawks')
    expect(g).not.toHaveProperty('extra')
  })

  it('detects whether anything was entered', () => {
    expect(hasAnyInput(EMPTY_GAME)).toBe(false)
    expect(hasAnyInput({ ...EMPTY_GAME, venue: 'Arena' })).toBe(true)
  })
})
