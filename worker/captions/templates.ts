// DEMO captions: fixed templates filled in with the user's game details.
// Not AI. They use only the facts provided, so they never invent names,
// numbers or results. A test runs every template through the fact check.
import type { CategoryId } from '../../shared/analysis.ts'
import { outcomeOf } from '../../shared/captions.ts'
import type { CaptionDraft, CaptionFacts } from '../../shared/captions.ts'

const pick = <T>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length]

function matchup(f: CaptionFacts): string {
  const word = f.homeAway === 'away' ? 'at' : 'vs.'
  return `${f.team} ${word} ${f.opponent}`
}

function whereWhen(f: CaptionFacts): string {
  const parts: string[] = []
  if (f.venue) parts.push(`at ${f.venue}`)
  if (f.dateLabel) parts.push(`on ${f.dateLabel.replace(/, \d{4}$/, '')}`)
  return parts.join(' ')
}

/** Score line only when the user entered it. */
function scoreLine(f: CaptionFacts): string {
  if (f.teamScore === '' || f.opponentScore === '') return ''
  const prefix = f.status === 'final' ? 'Final' : 'Score update'
  return `${prefix}: ${f.team} ${f.teamScore}, ${f.opponent} ${f.opponentScore}.`
}

function resultPhrase(f: CaptionFacts): string {
  const o = outcomeOf(f)
  if (o === 'win') return `A win for ${f.team}`
  if (o === 'loss') return `Proud of the fight from ${f.team}`
  if (o === 'tie') return 'It ends all square'
  return ''
}

const SCENE: Record<CategoryId, { pro: string[]; hype: string[]; short: string[]; story: string[] }> = {
  'game-action': {
    pro: ['Game action from', 'Highlights from', 'In-game photos from'],
    hype: ['Locked in', 'Full effort', 'All gas'],
    short: ['Locked in.', 'Game face on.', 'In the zone.'],
    story: ['Every play tells part of the story', 'Heart and hustle on every play', 'The action never stopped'],
  },
  celebration: {
    pro: ['Celebration moments from', 'Moments to remember from', 'Celebrations from'],
    hype: ['Let’s go', 'Moments like these', 'Pure energy'],
    short: ['Moments like these.', 'Big energy.', 'Let’s go!'],
    story: ['Some moments you celebrate together', 'This is why we play', 'The moments we work for'],
  },
  coaching: {
    pro: ['Coaching moments from', 'From the coaching staff at', 'Strategy and instruction from'],
    hype: ['Dialed in', 'Next play mentality', 'Locked in together'],
    short: ['Dialed in.', 'Next play.', 'Together.'],
    story: ['Behind every play is a plan', 'The conversations that shape the game', 'Every timeout is a lesson'],
  },
  bench: {
    pro: ['Bench reactions from', 'From the bench at', 'Sideline reactions from'],
    hype: ['Bench energy', 'The whole squad', 'Every one of us'],
    short: ['Bench energy.', 'Whole squad.', 'Team first.'],
    story: ['The bench feels every moment', 'Every teammate is part of it', 'Support from the sideline never stops'],
  },
  crowd: {
    pro: ['The atmosphere at', 'Fans and atmosphere from', 'The scene at'],
    hype: ['What a crowd', 'Our fans brought it', 'The energy was real'],
    short: ['What a crowd.', 'Thank you, fans.', 'Loud and proud.'],
    story: ['Thank you to everyone who showed up', 'Our fans make every game special', 'The crowd was part of every moment'],
  },
  other: {
    pro: ['Photos from', 'Scenes from', 'More from'],
    hype: ['Game day vibes', 'All in', 'Here we go'],
    short: ['Game day.', 'All in.', 'Here we go.'],
    story: ['Game day is more than the game', 'The moments around the game matter too', 'Behind the scenes on game day'],
  },
}

const HYPE_EMOJI = ['🔥', '💪', '⚡', '🙌']

function tagLine(f: CaptionFacts): string {
  const tags = f.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`))
  const parts = [...(f.teamHandle ? [`@${f.teamHandle.replace(/^@/, '')}`] : []), ...tags]
  return parts.length ? `\n\n${parts.join(' ')}` : ''
}

const join = (...parts: string[]) => parts.filter(Boolean).join(' ').replace(/\s+([.,!])/g, '$1').trim()

export function templateCaptions(f: CaptionFacts, category: CategoryId, variant = 0): CaptionDraft[] {
  const s = SCENE[category]
  const m = matchup(f)
  const ww = whereWhen(f)
  const occasion = f.occasion ? ` (${f.occasion})` : ''
  const score = scoreLine(f)
  const result = resultPhrase(f)
  const upcoming = f.status === 'upcoming'
  const sport = f.sport ? ` ${f.sport.toLowerCase()}` : ''
  const tags = tagLine(f)
  const emoji = pick(HYPE_EMOJI, variant)

  const professional = join(
    `${pick(s.pro, variant)} ${m}${sport}${occasion}${ww ? ` ${ww}` : ''}.`,
    score,
    upcoming && f.timeLabel ? `Starts at ${f.timeLabel}.` : '',
  )

  const energetic = join(
    `${pick(s.hype, variant)}! ${emoji}`,
    result ? `${result}!` : upcoming ? `Game day: ${m}!` : `${m}!`,
    f.occasion ? `${f.occasion} vibes.` : '',
  )

  const short = join(pick(s.short, variant), result && f.status === 'final' ? `${result}.` : m)

  const story = join(
    `${pick(s.story, variant)}.`,
    `${m}${ww ? ` ${ww}` : ''}${occasion}.`,
    score,
    f.status === 'in-progress' ? 'More to come.' : '',
  )

  return [
    { tone: 'professional', text: professional + tags },
    { tone: 'energetic', text: energetic + tags },
    { tone: 'short', text: short + tags },
    { tone: 'storytelling', text: story + tags },
  ]
}
