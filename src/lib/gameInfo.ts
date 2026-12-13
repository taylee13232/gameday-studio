// Game information: defaults, validation, formatting, and safe loading.
import type { GameInfo, GameStatus, HomeAway, PlatformId } from '../../shared/types.ts'
import { isTimeZone } from './gameClock.ts'
import { GAME_STATUSES, HOME_AWAY, PLATFORMS, SPORTS } from './options.ts'

export const EMPTY_GAME: GameInfo = {
  sport: '',
  sportOther: '',
  team: '',
  opponent: '',
  homeAway: 'home',
  date: '',
  time: '',
  timeZone: '',
  venue: '',
  occasion: '',
  status: 'upcoming',
  teamScore: '',
  opponentScore: '',
  notes: '',
  platform: '',
  teamHandle: '',
  hashtags: '',
}

export const LIMITS = {
  name: 80,
  venue: 120,
  occasion: 80,
  notes: 1000,
  handle: 30,
  hashtags: 300,
} as const

export type GameField = keyof GameInfo
export type GameErrors = Partial<Record<GameField, string>>

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const HANDLE_RE = /^[A-Za-z0-9_.]+$/
const HASHTAG_RE = /^#?[\p{L}\p{N}_]+$/u

/** Parses YYYY-MM-DD as a local calendar date (not UTC), or null if invalid. */
export function parseLocalDate(value: string): Date | null {
  const m = DATE_RE.exec(value)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return date
}

export function formatGameDate(value: string, style: 'long' | 'short' = 'long'): string {
  const date = parseLocalDate(value)
  if (!date) return ''
  return date.toLocaleDateString(undefined, {
    weekday: style === 'long' ? 'long' : 'short',
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatGameTime(value: string): string {
  if (!TIME_RE.test(value)) return ''
  const [h, m] = value.split(':').map(Number)
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export function sportLabel(game: GameInfo): string {
  if (game.sport === 'other') return game.sportOther.trim()
  return SPORTS.find((s) => s.id === game.sport)?.label ?? ''
}

export function platformLabel(id: GameInfo['platform']): string {
  return PLATFORMS.find((p) => p.id === id)?.label ?? ''
}

export function needsScore(status: GameStatus): boolean {
  return status === 'in-progress' || status === 'final'
}

export function splitHashtags(value: string): string[] {
  return value.split(/[\s,]+/).filter(Boolean)
}

export function validateGame(game: GameInfo): GameErrors {
  const errors: GameErrors = {}
  const team = game.team.trim()
  const opponent = game.opponent.trim()

  if (!game.sport) errors.sport = 'Choose a sport.'
  else if (game.sport === 'other' && !game.sportOther.trim()) errors.sportOther = 'Enter the sport.'

  if (!team) errors.team = 'Enter your team name.'
  if (!opponent) errors.opponent = 'Enter the opponent.'
  else if (team && team.toLowerCase() === opponent.toLowerCase())
    errors.opponent = 'Opponent must be different from your team.'

  if (!game.date) errors.date = 'Choose the game date.'
  else if (!parseLocalDate(game.date)) errors.date = 'Enter a valid date.'

  if (game.time && !TIME_RE.test(game.time)) errors.time = 'Enter a valid time.'

  if (needsScore(game.status)) {
    if (!/^\d{1,3}$/.test(game.teamScore)) errors.teamScore = 'Enter your team’s score.'
    if (!/^\d{1,3}$/.test(game.opponentScore)) errors.opponentScore = 'Enter the opponent’s score.'
  }

  if (!game.platform) errors.platform = 'Choose a platform.'

  const handle = game.teamHandle.trim()
  if (handle && !HANDLE_RE.test(handle))
    errors.teamHandle = 'Use only letters, numbers, periods and underscores.'

  const badTag = splitHashtags(game.hashtags).find((t) => !HASHTAG_RE.test(t))
  if (badTag) errors.hashtags = `“${badTag}” isn’t a valid hashtag. Use letters, numbers and underscores.`

  return errors
}

/** Required items for the setup checklist, in form order. */
export function setupChecklist(game: GameInfo): { field: GameField; label: string; done: boolean }[] {
  const errors = validateGame(game)
  const items: { field: GameField; label: string; done: boolean }[] = [
    { field: game.sport === 'other' ? 'sportOther' : 'sport', label: 'Sport', done: !errors.sport && !errors.sportOther },
    { field: 'team', label: 'Your team', done: !errors.team },
    { field: 'opponent', label: 'Opponent', done: !errors.opponent },
    { field: 'date', label: 'Game date', done: !errors.date },
  ]
  if (needsScore(game.status)) {
    items.push({
      field: errors.teamScore ? 'teamScore' : 'opponentScore',
      label: 'Score',
      done: !errors.teamScore && !errors.opponentScore,
    })
  }
  items.push({ field: 'platform', label: 'Platform', done: !errors.platform })
  return items
}

export function isSetupComplete(game: GameInfo): boolean {
  return Object.keys(validateGame(game)).length === 0
}

/** True once the user has entered anything beyond the defaults. */
export function hasAnyInput(game: GameInfo): boolean {
  return (Object.keys(EMPTY_GAME) as GameField[]).some((k) => game[k] !== EMPTY_GAME[k])
}

function str(value: unknown, max = 2000): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

/** Rebuilds a GameInfo from stored data, dropping anything malformed. */
export function sanitizeGame(raw: unknown): GameInfo {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const sportIds = SPORTS.map((s) => s.id) as string[]
  return {
    sport: oneOf(r.sport, sportIds, ''),
    sportOther: str(r.sportOther, LIMITS.name),
    team: str(r.team, LIMITS.name),
    opponent: str(r.opponent, LIMITS.name),
    homeAway: oneOf<HomeAway>(r.homeAway, HOME_AWAY.map((h) => h.id), 'home'),
    date: str(r.date, 10),
    time: str(r.time, 5),
    timeZone: isTimeZone(str(r.timeZone, 64)) ? str(r.timeZone, 64) : '',
    venue: str(r.venue, LIMITS.venue),
    occasion: str(r.occasion, LIMITS.occasion),
    status: oneOf<GameStatus>(r.status, GAME_STATUSES.map((s) => s.id), 'upcoming'),
    teamScore: str(r.teamScore, 3).replace(/\D/g, ''),
    opponentScore: str(r.opponentScore, 3).replace(/\D/g, ''),
    notes: str(r.notes, LIMITS.notes),
    platform: oneOf<PlatformId | ''>(r.platform, ['', ...PLATFORMS.map((p) => p.id)], ''),
    teamHandle: str(r.teamHandle, LIMITS.handle),
    hashtags: str(r.hashtags, LIMITS.hashtags),
  }
}
