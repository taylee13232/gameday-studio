// Captions: tones, the facts captions may use, platform length limits, and the
// fact check that flags anything not found in the user's game details.
// Shared by the Worker (writing captions) and the app (editing and checking them).
import type { CategoryId } from './analysis.ts'
import type { GameStatus, HomeAway, PlatformId } from './types.ts'

export const TONES = [
  { id: 'professional', label: 'Professional', description: 'Clear and polished, like an official release.' },
  { id: 'energetic', label: 'Energetic', description: 'Hype and exclamation, made for fans.' },
  { id: 'short', label: 'Short and catchy', description: 'A quick line that fits anywhere.' },
  { id: 'storytelling', label: 'Storytelling', description: 'Sets the scene and tells the moment.' },
] as const
export type ToneId = (typeof TONES)[number]['id']
export const TONE_IDS = TONES.map((t) => t.id) as ToneId[]

/** Most options kept for one group (new options plus the one the user picked). */
export const MAX_OPTIONS = 5

/**
 * The only facts a caption may use, prepared by the app from Game Setup.
 * Display strings are pre-formatted in US English so captions and checks agree.
 */
export interface CaptionFacts {
  sport: string
  team: string
  opponent: string
  homeAway: HomeAway
  /** e.g. "Saturday, November 15, 2026" */
  dateLabel: string
  /** e.g. "Nov 15" */
  dateShort: string
  weekday: string
  /** e.g. "7:00 PM", or "" */
  timeLabel: string
  venue: string
  occasion: string
  status: GameStatus
  teamScore: string
  opponentScore: string
  notes: string
  platform: PlatformId | ''
  teamHandle: string
  hashtags: string[]
}

export interface CaptionGroupInput {
  groupId: CategoryId
  photoCount: number
  /** AI descriptions of photos in the group (text only). Empty in demo mode. */
  descriptions: string[]
}

export interface CaptionsRequest {
  facts: CaptionFacts
  group: CaptionGroupInput
  /** Changes the wording of template captions so "new options" differ. */
  variant?: number
}

export interface CaptionDraft {
  tone: ToneId
  text: string
}

export interface CaptionsResponse {
  mode: 'demo' | 'live'
  captions: CaptionDraft[]
  usage?: { model: string; inputTokens: number; outputTokens: number; costUsd: number }
}

// ---- Platform limits -----------------------------------------------------------
// Verified 2026-12-12 in each platform's official developer documentation.
// Facebook and LinkedIn publish no number there, so no limit is enforced for them.

export interface PlatformLimit {
  max: number | null
  /** How the platform counts. */
  counting: 'utf16' | 'x-weighted' | 'threads'
  note: string
  source: string | null
  maxHashtags?: number
}

export const PLATFORM_LIMITS: Record<PlatformId, PlatformLimit> = {
  instagram: {
    max: 2200,
    counting: 'utf16',
    maxHashtags: 30,
    note: 'Up to 2,200 characters and 30 hashtags.',
    source: 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media',
  },
  x: {
    max: 280,
    counting: 'x-weighted',
    note: '280 characters. Emoji count as 2 and links as 23 (standard accounts).',
    source: 'https://docs.x.com/fundamentals/counting-characters',
  },
  facebook: { max: null, counting: 'utf16', note: 'Facebook doesn’t publish a limit in its developer docs.', source: null },
  linkedin: { max: null, counting: 'utf16', note: 'LinkedIn doesn’t publish a limit in its developer docs.', source: null },
  tiktok: {
    max: 2200,
    counting: 'utf16',
    note: 'Up to 2,200 characters.',
    source: 'https://developers.tiktok.com/doc/content-posting-api-reference-direct-post',
  },
  threads: {
    max: 500,
    counting: 'threads',
    note: '500 characters. Each emoji counts as its size in bytes.',
    source: 'https://developers.facebook.com/docs/threads/posts',
  },
}

const URL_RE = /\bhttps?:\/\/\S+/gi
const EMOJI_RE = /\p{Extended_Pictographic}/u
const WIDE_RE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u

function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].map((s) => s.segment)
  }
  return [...text]
}

/** Characters as the platform counts them. */
export function platformLength(text: string, platform: PlatformId | ''): number {
  const counting = platform ? PLATFORM_LIMITS[platform].counting : 'utf16'
  if (counting === 'utf16') return text.length
  if (counting === 'x-weighted') {
    let n = 0
    const withoutUrls = text.normalize('NFC').replace(URL_RE, () => {
      n += 23
      return ''
    })
    for (const g of graphemes(withoutUrls)) n += EMOJI_RE.test(g) || WIDE_RE.test(g) ? 2 : 1
    return n
  }
  // Threads: emoji count as their UTF-8 byte length.
  const enc = new TextEncoder()
  return graphemes(text).reduce((n, g) => n + (EMOJI_RE.test(g) ? enc.encode(g).length : 1), 0)
}

export function hashtagCount(text: string): number {
  return (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length
}

// ---- Fact check ------------------------------------------------------------------

export type FlagKind = 'number' | 'name' | 'result' | 'handle'

export interface VerifyFlag {
  kind: FlagKind
  /** The words in the caption that need checking. */
  text: string
  message: string
}

const RESULT_WIN = /\b(win|wins|won|winning|victory|victories|victorious|beat|beats|beating|defeated|defeats|triumph|clinch(?:es|ed)?|sweep|swept|undefeated)\b/gi
const RESULT_LOSS = /\b(loss|losses|lost|lose|loses|losing|fell|falls|defeat|beaten|dropped|drops)\b/gi
const RESULT_TIE = /\b(tie|tied|ties|draw|drew)\b/gi
const RESULT_OTHER = /\b(champions?|championship|title|record|streak|upset|comeback|overtime)\b/gi

/** Capitalized words that are fine at any position in a caption. */
const COMMON = new Set(
  `a an and are as at be but by for from go game games gameday day days final finals first full get got great here home how in is it its it's let let's lets like live look more new next night no not of on one our out over own see so that the their them they this time to today tonight tomorrow up us vs we what when where who why with you your yours yes all always another back big bring brings ready every everyone everything fan fans family thank thanks proud pride crowd team teams squad energy moment moments action season senior seniors coach coaches coaching bench sideline court field pitch rink pool track course stadium arena gym gymnasium huddle timeout halftime kickoff tipoff tip warmup warmups match matchup showdown rivalry conference opener home-opener homecoming photo photos gallery recap highlights behind scenes heart hustle effort grit focus locked dialed believe rise together whole ever never just still keep stay don't can't won't we're it's that's here's there's off around through after before during this weekend week weekday`
    .split(/\s+/),
)
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3))
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

function factsText(f: CaptionFacts): string {
  return [
    f.sport,
    f.team,
    f.opponent,
    f.dateLabel,
    f.dateShort,
    f.weekday,
    f.timeLabel,
    f.venue,
    f.occasion,
    f.teamScore,
    f.opponentScore,
    f.notes,
    f.teamHandle,
    ...f.hashtags,
  ].join(' \n ')
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []

/** Outcome from the entered score, or null if the game isn't final with both scores. */
export function outcomeOf(f: CaptionFacts): 'win' | 'loss' | 'tie' | null {
  if (f.status !== 'final' || f.teamScore === '' || f.opponentScore === '') return null
  const a = Number(f.teamScore)
  const b = Number(f.opponentScore)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return a > b ? 'win' : a < b ? 'loss' : 'tie'
}

/**
 * Flags numbers, names and result claims that aren't backed by the game details.
 * This is a safety net, not a guarantee: it asks the user to verify, and it can
 * miss things (for example names written in lowercase).
 */
export function factCheck(text: string, f: CaptionFacts): VerifyFlag[] {
  const flags: VerifyFlag[] = []
  const seen = new Set<string>()
  const add = (flag: VerifyFlag) => {
    const key = `${flag.kind}:${flag.text.toLowerCase()}`
    if (!seen.has(key)) {
      seen.add(key)
      flags.push(flag)
    }
  }
  const facts = factsText(f)
  const factWords = new Set(words(facts))
  const factNumbers = new Set(facts.match(/\d+/g) ?? [])
  // Calendar numbers that come from the date itself.
  const dateNums = f.dateLabel.match(/\d+/g) ?? []
  for (const n of dateNums) factNumbers.add(n)
  const handle = f.teamHandle.replace(/^@/, '').toLowerCase()

  // Handles
  for (const m of text.matchAll(/(^|[^\w])@([A-Za-z0-9_.]+)/g)) {
    if (m[2].toLowerCase() !== handle) add({ kind: 'handle', text: `@${m[2]}`, message: `@${m[2]} isn’t your team handle in Game Setup.` })
  }

  // Numbers (ignore those inside @handles and #hashtags that came from Game Setup)
  const factTags = new Set(f.hashtags.map((h) => h.replace(/^#/, '').toLowerCase()))
  const scrubbed = text
    .replace(/(^|[^\w])@[A-Za-z0-9_.]+/g, ' ')
    .replace(/#([\p{L}\p{N}_]+)/gu, (all, tag: string) => (factTags.has(tag.toLowerCase()) ? ' ' : all))
    .replace(URL_RE, ' ')
  for (const m of scrubbed.matchAll(/\d+(?:[.,:]\d+)*/g)) {
    const parts = m[0].split(/[.,:]/)
    if (parts.every((p) => factNumbers.has(p) || factNumbers.has(String(Number(p))))) continue
    add({ kind: 'number', text: m[0], message: `“${m[0]}” isn’t in your game details.` })
  }

  // Result claims
  const outcome = outcomeOf(f)
  const resultClaim = (re: RegExp, kind: 'win' | 'loss' | 'tie' | 'other') => {
    for (const m of scrubbed.matchAll(re)) {
      const word = m[0]
      if (factWords.has(word.toLowerCase())) continue // the user wrote it in their details
      if (kind === 'other') {
        add({ kind: 'result', text: word, message: `“${word}” makes a claim your game details don’t support.` })
      } else if (outcome === null) {
        add({ kind: 'result', text: word, message: `“${word}” states a result, but the game isn’t marked final with a score.` })
      } else if (outcome !== kind) {
        add({ kind: 'result', text: word, message: `“${word}” doesn’t match the final score you entered.` })
      }
    }
  }
  resultClaim(RESULT_WIN, 'win')
  resultClaim(RESULT_LOSS, 'loss')
  resultClaim(RESULT_TIE, 'tie')
  resultClaim(RESULT_OTHER, 'other')

  // Names: capitalized words not found in the details or a short list of common words.
  // A single capitalized word that starts a sentence is ignored (it's usually just
  // the first word); two or more there, like "Jordan Smith", are still checked.
  const known = (w: string) => factWords.has(w) || COMMON.has(w) || MONTHS.includes(w) || MONTHS_SHORT.includes(w) || WEEKDAYS.includes(w)
  for (const m of scrubbed.matchAll(/(?<![#@\w'’])[A-Z][\p{L}'’.-]*(?:\s+[A-Z][\p{L}'’.-]*)*/gu)) {
    // A full word ending in a period ends the sentence ("…at Hawk Arena. Final: …"),
    // so the next capitalized word starts a new phrase. Short ones like "St." or "J." don't.
    const segments: string[][] = [[]]
    for (const token of m[0].split(/\s+/)) {
      segments[segments.length - 1].push(token)
      if (/\p{L}{4,}\.$/u.test(token)) segments.push([])
    }
    const before = scrubbed.slice(0, m.index).replace(/[ \t"“'‘(\p{Extended_Pictographic}\uFE0F]+$/u, '')
    segments.forEach((seg, i) => {
      if (seg.length === 0) return
      const phrase = seg.join(' ').replace(/[.'’-]+$/, '')
      let ws: string[] = words(phrase)
      const sentenceStart = i > 0 || before === '' || /[.!?:…\n]$/.test(before)
      if (sentenceStart) {
        if (ws.length === 1) return
        ws = ws.slice(1)
      }
      if (ws.some((w) => !known(w))) add({ kind: 'name', text: phrase, message: `“${phrase}” isn’t in your game details. Check that it’s correct.` })
    })
  }

  return flags
}
