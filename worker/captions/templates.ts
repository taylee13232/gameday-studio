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

/** Upcoming games only: when it starts is the useful part. Otherwise dates are left out. */
function gameTime(f: CaptionFacts): string {
  if (f.status !== 'upcoming') return ''
  const day = f.weekday || f.dateShort
  if (day && f.timeLabel) return `${day}, ${f.timeLabel}`
  return day || f.timeLabel
}

/** Score line only when the user entered it. */
function scoreLine(f: CaptionFacts): string {
  if (f.teamScore === '' || f.opponentScore === '') return ''
  const prefix = f.status === 'final' ? 'Final' : 'Score update'
  return `${prefix}: ${f.team} ${f.teamScore}, ${f.opponent} ${f.opponentScore}.`
}

interface Lines {
  /** Professional: what the photos show, completed by "from <matchup>". */
  pro: string[]
  /** Energetic: a fan-facing hype line. */
  hype: string[]
  /** Short: one line that stands on its own. */
  short: string[]
  /** Storytelling: the opening sentence about the moment. */
  story: string[]
}

// Each list has four entries, so "new options" always changes every tone.
// Words describe the moment, never who is in it; no numbers, names or results.
const LINES: Record<CategoryId, Lines> = {
  'game-action': {
    pro: ['Game action', 'In-game photos', 'Scenes from the action', 'Photos from the game'],
    hype: ['Locked in from the first whistle', 'Full effort on every play', 'Making plays all game long', 'Nothing but hustle'],
    short: ['Locked in.', 'In the zone.', 'Making moves.', 'Game face on.'],
    story: [
      'Every play mattered.',
      'The intensity stayed high from start to finish.',
      'Hours of practice show up in moments like this.',
      'Eyes up, one play at a time.',
    ],
  },
  celebration: {
    pro: ['Celebration photos', 'Moments to remember', 'Team celebrations', 'Big moments'],
    hype: ['That feeling', 'Celebrate it together', 'Moments like these', 'Pure joy'],
    short: ['That feeling.', 'Moments like these.', 'Big energy.', 'This is why we play.'],
    story: [
      'Some moments are meant to be shared.',
      'All the early mornings and long practices lead to moments like this.',
      'When it all comes together, you celebrate it together.',
      'You could feel this one from the stands.',
    ],
  },
  coaching: {
    pro: ['Coaching moments', 'Instruction on the sideline', 'Coaches at work', 'Strategy and adjustments'],
    hype: ['Dialed in', 'Next play mentality', 'Locked in together', 'Coached up'],
    short: ['Dialed in.', 'Next play.', 'The plan.', 'Coached up.'],
    story: [
      'Behind every big play is a plan.',
      'A quick word, a small adjustment, and everyone is back on the same page.',
      'Some of the most important moments happen in the huddle.',
      'Teaching never stops, even in the middle of a game.',
    ],
  },
  bench: {
    pro: ['Bench reactions', 'Reactions from the bench', 'Sideline reactions', 'The view from the bench'],
    hype: ['The bench is ready', 'Whole squad energy', 'Bench mob', 'Every teammate all in'],
    short: ['Bench energy.', 'Whole squad.', 'Team first.', 'All of us.'],
    story: [
      'The bench feels every play.',
      'Not every big moment happens on the court or the field. Some happen right here.',
      'Every teammate plays a part, whether they are in the game or cheering it on.',
      'You can learn a lot about a team by watching its bench.',
    ],
  },
  crowd: {
    pro: ['The atmosphere', 'Fans and atmosphere', 'Fans in the stands', 'Game day atmosphere'],
    hype: ['What a crowd', 'Our fans showed up', 'The energy in here', 'Loud from start to finish'],
    short: ['What a crowd.', 'Thank you, fans.', 'Loud and proud.', 'Our people.'],
    story: [
      'You could hear this crowd from the parking lot.',
      'A big thank you to every fan who showed up and made noise.',
      'The energy in the stands was something else, and the team felt every bit of it.',
      'Game day is better with a crowd like this one.',
    ],
  },
  other: {
    pro: ['Photos', 'Scenes', 'More moments', 'Behind the scenes'],
    hype: ['Game day vibes', 'All in', 'Here we go', 'Locked in on game day'],
    short: ['Game day.', 'All in.', 'Here we go.', 'Ready to go.'],
    story: [
      'Game day is about more than the game.',
      'The moments around the game matter too.',
      'Before the noise, there is the work.',
      'A look at the little things that make game day what it is.',
    ],
  },
}

const HYPE_EMOJI = ['🔥', '💪', '⚡', '🙌']

/** In progress: the game is happening now. No invitations, no start times. */
const UNDERWAY = ['The action is underway.', 'Game on.', 'We’re underway.', 'Game day is here.']

function tagLine(f: CaptionFacts): string {
  const tags = f.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`))
  const parts = [...(f.teamHandle ? [`@${f.teamHandle.replace(/^@/, '')}`] : []), ...tags]
  return parts.length ? `\n\n${parts.join(' ')}` : ''
}

const join = (...parts: string[]) => parts.filter(Boolean).join(' ').replace(/\s+([.,!])/g, '$1').trim()

export function templateCaptions(f: CaptionFacts, category: CategoryId, variant = 0): CaptionDraft[] {
  const l = LINES[category]
  const m = matchup(f)
  const venue = f.venue ? ` at ${f.venue}` : ''
  const score = scoreLine(f)
  const outcome = f.status === 'final' ? outcomeOf(f) : null
  const upcoming = f.status === 'upcoming'
  const when = gameTime(f)
  // "Riverside Hawks basketball vs. Lakeview Lions"
  const teamSport = `${f.team}${f.sport ? ` ${f.sport.toLowerCase()}` : ''}`
  const proMatchup = `${teamSport} ${f.homeAway === 'away' ? 'at' : 'vs.'} ${f.opponent}`
  const tags = tagLine(f)
  const emoji = pick(HYPE_EMOJI, variant)

  // Professional: what, who and where, then the score. Reads like an official post.
  const live = f.status === 'in-progress'
  const professional = join(
    `${pick(l.pro, variant)} from ${proMatchup}${venue}${f.occasion ? ` (${f.occasion})` : ''}.`,
    score || (live ? 'The game is underway.' : ''),
    upcoming && when ? `Game time: ${when}.` : '',
  )

  // Energetic: talks to fans. No venue, no logistics.
  const cheer =
    outcome === 'win'
      ? `${f.team} gets it done!`
      : outcome === 'loss'
        ? `Proud of this group. On to the next one.`
        : outcome === 'tie'
          ? `All square at the end. What a battle.`
          : upcoming
            ? `${f.opponent} game${when ? `, ${when}` : ''}. Be there!`
            : live
              ? `${pick(UNDERWAY, variant)} Let’s go, ${f.team}!`
              : `Let’s go, ${f.team}!`
  const energetic = join(`${pick(l.hype, variant)}! ${emoji}`, cheer, f.occasion ? `Happy ${f.occasion}!` : '')

  // Short: one line, plus the matchup so it makes sense on its own.
  const short = join(pick(l.short, variant), outcome === 'win' ? `Win for ${f.team}.` : `${m}.`)

  // Storytelling: the moment first, then the setting, then how it ended (if known).
  const setting = f.occasion ? `${f.occasion}: ${m}${venue}.` : `${m}${venue}.`
  const ending =
    outcome === 'loss'
      ? 'Not the result we wanted, but this team kept fighting.'
      : f.status === 'in-progress'
        ? 'More to come.'
        : ''
  const story = join(pick(l.story, variant), setting, score, ending)

  return [
    { tone: 'professional', text: professional + tags },
    { tone: 'energetic', text: energetic + tags },
    { tone: 'short', text: short + tags },
    { tone: 'storytelling', text: story + tags },
  ]
}
