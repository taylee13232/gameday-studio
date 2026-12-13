// Whether a game has started, in the game's own time zone. Every case passes an
// explicit "now" and time zone, so results don't depend on the test machine.
import { describe, expect, it } from 'vitest'
import { EMPTY_GAME } from './gameInfo.ts'
import { effectiveStatus, gameStartMs, todayIn } from './gameClock.ts'
import { toCaptionFacts } from './captions.ts'

const NY = 'America/New_York'
const LA = 'America/Los_Angeles'
const at = (iso: string) => new Date(iso)
const game = (o: Partial<{ status: 'upcoming' | 'in-progress' | 'final'; date: string; time: string; timeZone: string }>) => ({
  status: 'upcoming' as const,
  date: '2026-11-14',
  time: '08:00',
  timeZone: NY,
  ...o,
})

describe('game start time', () => {
  it('reads the date and time in the game’s time zone', () => {
    // 8:00 AM Eastern in November (EST, UTC-5) is 13:00 UTC.
    expect(new Date(gameStartMs('2026-11-14', '08:00', NY)!).toISOString()).toBe('2026-11-14T13:00:00.000Z')
    // The same wall time in Pacific is three hours later.
    expect(new Date(gameStartMs('2026-11-14', '08:00', LA)!).toISOString()).toBe('2026-11-14T16:00:00.000Z')
  })

  it('handles daylight saving time', () => {
    // Summer (EDT, UTC-4).
    expect(new Date(gameStartMs('2026-07-04', '19:00', NY)!).toISOString()).toBe('2026-07-04T23:00:00.000Z')
    // The day clocks spring forward (2026-03-08): 3:30 PM is already EDT.
    expect(new Date(gameStartMs('2026-03-08', '15:30', NY)!).toISOString()).toBe('2026-03-08T19:30:00.000Z')
    // The day clocks fall back (2026-11-01): 7:00 PM is EST.
    expect(new Date(gameStartMs('2026-11-01', '19:00', NY)!).toISOString()).toBe('2026-11-02T00:00:00.000Z')
  })

  it('needs a valid date and time', () => {
    expect(gameStartMs('', '08:00', NY)).toBeNull()
    expect(gameStartMs('2026-11-14', '', NY)).toBeNull()
    expect(gameStartMs('2026-11-14', '25:00', NY)).toBeNull()
  })
})

describe('game status right now', () => {
  it('a game starting in the future is upcoming', () => {
    expect(effectiveStatus(game({}), at('2026-11-14T12:59:00Z'))).toBe('upcoming') // 7:59 AM Eastern
    expect(effectiveStatus(game({}), at('2026-11-13T20:00:00Z'))).toBe('upcoming') // the day before
  })

  it('a game that started 30 minutes ago is in progress', () => {
    expect(effectiveStatus(game({}), at('2026-11-14T13:30:00Z'))).toBe('in-progress') // 8:30 AM Eastern
    expect(effectiveStatus(game({}), at('2026-11-14T13:00:00Z'))).toBe('in-progress') // right at the start
  })

  it('a game marked final stays final, whatever the clock says', () => {
    expect(effectiveStatus(game({ status: 'final' }), at('2026-11-10T00:00:00Z'))).toBe('final')
    expect(effectiveStatus(game({ status: 'final' }), at('2026-12-01T00:00:00Z'))).toBe('final')
  })

  it('a game that started long ago but isn’t marked final is in progress, never final', () => {
    expect(effectiveStatus(game({}), at('2026-11-20T00:00:00Z'))).toBe('in-progress')
    // Marked in progress by hand: kept, even before the listed start time.
    expect(effectiveStatus(game({ status: 'in-progress' }), at('2026-11-14T12:00:00Z'))).toBe('in-progress')
  })

  it('compares in the game’s time zone, not UTC or the device', () => {
    // 15:30 UTC is 10:30 AM Eastern (started) but 7:30 AM Pacific (not yet).
    const now = at('2026-11-14T15:30:00Z')
    expect(effectiveStatus(game({ timeZone: NY }), now)).toBe('in-progress')
    expect(effectiveStatus(game({ timeZone: LA }), now)).toBe('upcoming')
  })

  it('handles the date boundary', () => {
    // A late game: 11:30 PM Pacific on Nov 14 is 07:30 UTC on Nov 15.
    const late = game({ time: '23:30', timeZone: LA })
    expect(effectiveStatus(late, at('2026-11-15T06:00:00Z'))).toBe('upcoming') // 10:00 PM Pacific, Nov 14
    expect(effectiveStatus(late, at('2026-11-15T07:45:00Z'))).toBe('in-progress')

    // No start time: the game counts as started only once its date is over where it's played.
    const allDay = game({ time: '', timeZone: 'Pacific/Honolulu' })
    const now = at('2026-11-15T05:00:00Z') // Nov 14, 7:00 PM in Honolulu; Nov 15 in New York
    expect(todayIn('Pacific/Honolulu', now)).toBe('2026-11-14')
    expect(effectiveStatus(allDay, now)).toBe('upcoming')
    expect(effectiveStatus({ ...allDay, timeZone: NY }, now)).toBe('in-progress')
  })

  it('falls back to the device’s time zone when none is set', () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const start = gameStartMs('2026-11-14', '08:00', tz)!
    expect(effectiveStatus(game({ timeZone: '' }), new Date(start - 60_000))).toBe('upcoming')
    expect(effectiveStatus(game({ timeZone: '' }), new Date(start + 60_000))).toBe('in-progress')
  })
})

describe('caption facts use the status right now', () => {
  const base = { ...EMPTY_GAME, team: 'Hawks', opponent: 'Lions', date: '2026-11-14', time: '08:00', timeZone: NY }
  it('switches to in progress after the start time, and keeps scores hidden', () => {
    expect(toCaptionFacts(base, effectiveStatus(base, at('2026-11-14T12:00:00Z'))).status).toBe('upcoming')
    const live = toCaptionFacts({ ...base, teamScore: '3', opponentScore: '1' }, effectiveStatus(base, at('2026-11-14T13:30:00Z')))
    expect(live.status).toBe('in-progress')
    // Scores weren't asked for while the game was marked "Not started", so none are used.
    expect([live.teamScore, live.opponentScore]).toEqual(['', ''])
  })
})
