// Turns Game Setup into the facts captions may use (formatted in US English so
// captions and the fact check agree), plus small helpers for the Captions page.
import type { CaptionFacts } from '../../shared/captions.ts'
import type { GameInfo, GameStatus } from '../../shared/types.ts'
import { effectiveStatus } from './gameClock.ts'
import { needsScore, parseLocalDate, sportLabel, splitHashtags } from './gameInfo.ts'

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

/**
 * `status` defaults to the game's status right now: a game still marked "Not
 * started" after its start time is treated as in progress (see gameClock.ts).
 */
export function toCaptionFacts(game: GameInfo, status: GameStatus = effectiveStatus(game)): CaptionFacts {
  const d = parseLocalDate(game.date)
  const t = TIME_RE.exec(game.time)
  const scores = needsScore(game.status)
  return {
    sport: sportLabel(game),
    team: game.team.trim(),
    opponent: game.opponent.trim(),
    homeAway: game.homeAway,
    dateLabel: d ? d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '',
    dateShort: d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '',
    weekday: d ? d.toLocaleDateString('en-US', { weekday: 'long' }) : '',
    timeLabel: t ? new Date(2000, 0, 1, Number(t[1]), Number(t[2])).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '',
    venue: game.venue.trim(),
    occasion: game.occasion.trim(),
    status,
    teamScore: scores ? game.teamScore.trim() : '',
    opponentScore: scores ? game.opponentScore.trim() : '',
    notes: game.notes.trim(),
    platform: game.platform,
    teamHandle: game.teamHandle.trim().replace(/^@/, ''),
    hashtags: splitHashtags(game.hashtags),
  }
}

/** Stable fingerprint of the facts, to notice when Game Setup changed after writing. */
export function factsKey(f: CaptionFacts): string {
  return JSON.stringify(f)
}
