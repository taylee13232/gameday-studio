// Works out whether a game has started, from its date and start time in the
// game's own time zone, so captions don't invite people to a game that's already
// underway. Only the user marks a game Final: a start time in the past means
// "in progress", never "over".
import type { GameStatus } from '../../shared/types.ts'

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function isTimeZone(tz: string): boolean {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Wall-clock parts of an instant in a time zone. */
function partsIn(ms: number, timeZone: string) {
  const out: Record<string, number> = {}
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value)
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number }
}

/** How far the zone is ahead of UTC at that instant, in ms. */
function offsetAt(ms: number, timeZone: string): number {
  const p = partsIn(ms, timeZone)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
}

/**
 * The instant a game starts: date (YYYY-MM-DD) and time (HH:MM) read as local
 * time in `timeZone`. Handles daylight-saving changes. Null without a valid date and time.
 */
export function gameStartMs(date: string, time: string, timeZone: string): number | null {
  const d = DATE_RE.exec(date)
  const t = TIME_RE.exec(time)
  if (!d || !t) return null
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]))
  // Guess with the offset at the wall time, then correct once for a DST change in between.
  let ms = wall - offsetAt(wall, timeZone)
  ms = wall - offsetAt(ms, timeZone)
  return ms
}

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now: Date): string {
  const p = partsIn(now.getTime(), timeZone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export interface GameClockInput {
  status: GameStatus
  date: string
  time: string
  /** IANA time zone of the game; empty means this device's zone. */
  timeZone?: string
}

/**
 * The status captions should use right now:
 * - Final and In progress are used as the user set them.
 * - "Not started" becomes in progress once the start time has passed (or, with no
 *   start time, once the game's date is over), because the game is underway or
 *   done but not marked final. It never becomes final on its own.
 */
export function effectiveStatus(game: GameClockInput, now: Date = new Date()): GameStatus {
  if (game.status !== 'upcoming') return game.status
  const zone = game.timeZone && isTimeZone(game.timeZone) ? game.timeZone : deviceTimeZone()
  const start = gameStartMs(game.date, game.time, zone)
  if (start !== null) return now.getTime() >= start ? 'in-progress' : 'upcoming'
  if (DATE_RE.test(game.date) && game.date < todayIn(zone, now)) return 'in-progress'
  return 'upcoming'
}
