// @vitest-environment node
// Captions: templates use only the facts, the fact check catches invented
// details, platform counting, the route's checks, and the Claude request shape.
import { describe, expect, it } from 'vitest'
import { CATEGORY_IDS } from '../shared/analysis.ts'
import { factCheck, hashtagCount, outcomeOf, platformLength } from '../shared/captions.ts'
import type { CaptionFacts, CaptionsResponse } from '../shared/captions.ts'
import { CAPTION_SYSTEM_PROMPT, createClaudeCaptionProvider, readCaptions } from './captions/claude.ts'
import { demoCaptionProvider } from './captions/demo.ts'
import { templateCaptions } from './captions/templates.ts'
import worker from './index.ts'
import { handleCaptions } from './routes/captions.ts'

const base: CaptionFacts = {
  sport: 'Basketball',
  team: 'Riverside Hawks',
  opponent: 'Lakeview Lions',
  homeAway: 'home',
  dateLabel: 'Saturday, November 14, 2026',
  dateShort: 'Nov 14',
  weekday: 'Saturday',
  timeLabel: '7:00 PM',
  venue: 'Hawk Arena',
  occasion: 'Senior Night',
  status: 'final',
  teamScore: '72',
  opponentScore: '65',
  notes: '',
  platform: 'instagram',
  teamHandle: 'riversidehawks',
  hashtags: ['#GoHawks', 'HawkNation'],
}

const variants: Partial<CaptionFacts>[] = [
  {},
  { status: 'upcoming', teamScore: '', opponentScore: '' },
  { status: 'in-progress', teamScore: '30', opponentScore: '41' },
  { status: 'final', teamScore: '50', opponentScore: '61' },
  { status: 'final', teamScore: '2', opponentScore: '2', sport: 'Soccer' },
  { homeAway: 'away', venue: '', occasion: '', timeLabel: '', teamHandle: '', hashtags: [] },
  { homeAway: 'neutral', sport: '', platform: 'x' },
  { team: 'St. Mary’s', opponent: 'O’Connor Prep', venue: 'McKale Center' },
]

describe('template captions (demo mode)', () => {
  it('never contain anything the fact check flags, for every category, tone and variant', () => {
    for (const v of variants) {
      const f = { ...base, ...v }
      for (const cat of CATEGORY_IDS) {
        for (let variant = 0; variant < 4; variant++) {
          for (const c of templateCaptions(f, cat, variant)) {
            expect([cat, c.tone, c.text, factCheck(c.text, f)]).toEqual([cat, c.tone, c.text, []])
          }
        }
      }
    }
  })

  it('write one caption per tone, end with the handle and hashtags, and fit the platform', () => {
    const caps = templateCaptions(base, 'celebration')
    expect(caps.map((c) => c.tone)).toEqual(['professional', 'energetic', 'short', 'storytelling'])
    for (const c of caps) {
      expect(c.text.endsWith('@riversidehawks #GoHawks #HawkNation')).toBe(true)
      expect(platformLength(c.text, 'x')).toBeLessThanOrEqual(280)
    }
    expect(caps[2].text.split('\n\n')[0].length).toBeLessThanOrEqual(100)
  })

  it('state a result only for a final game with a score, and match it', () => {
    const text = (v: Partial<CaptionFacts>) => templateCaptions({ ...base, ...v }, 'celebration').map((c) => c.text).join('\n')
    expect(text({})).toMatch(/Win for Riverside Hawks|Riverside Hawks gets it done/)
    expect(text({})).toMatch(/Final: Riverside Hawks 72, Lakeview Lions 65/)
    expect(text({ teamScore: '50', opponentScore: '61' })).not.toMatch(/\bwins?\b/)
    const upcoming = text({ status: 'upcoming', teamScore: '', opponentScore: '' })
    expect(upcoming).not.toMatch(/\b(wins?|won|final|loss|lost)\b/i)
    expect(upcoming).toMatch(/Game time: Saturday, 7:00 PM/)
    expect(text({ status: 'in-progress', teamScore: '30', opponentScore: '41' })).toMatch(/Score update: Riverside Hawks 30, Lakeview Lions 41/)
  })

  it('leave the date out unless the game is upcoming', () => {
    const dateBits = /Nov(ember)? 14|Saturday|2026/
    for (const status of ['final', 'in-progress'] as const) {
      for (const cat of CATEGORY_IDS) {
        for (let v = 0; v < 4; v++) {
          for (const c of templateCaptions({ ...base, status }, cat, v)) expect(c.text, `${status} ${cat} ${c.tone}`).not.toMatch(dateBits)
        }
      }
    }
    // Upcoming: when it starts is useful, so it appears (in the professional and energetic captions only).
    const up = templateCaptions({ ...base, status: 'upcoming', teamScore: '', opponentScore: '' }, 'game-action')
    expect(up.filter((c) => /Saturday/.test(c.text)).map((c) => c.tone)).toEqual(['professional', 'energetic'])
  })

  it('match the game’s state: upcoming invites, in progress talks about the action, final recaps', () => {
    const all = (v: Partial<CaptionFacts>) =>
      CATEGORY_IDS.flatMap((cat) => [0, 1, 2, 3].flatMap((n) => templateCaptions({ ...base, ...v }, cat, n).map((c) => c.text)))
    const invite = /Be there|Game time|7:00 PM|Starts at/

    const upcoming = all({ status: 'upcoming', teamScore: '', opponentScore: '' })
    expect(upcoming.some((t) => invite.test(t))).toBe(true)

    // Started 30 minutes ago, not marked final, no score yet.
    const live = all({ status: 'in-progress', teamScore: '', opponentScore: '' })
    for (const t of live) expect(t).not.toMatch(invite)
    for (const t of live) expect(t).not.toMatch(/\b(Final|wins?|won|loss|lost)\b/)
    expect(live.some((t) => /underway|Game on|Game day is here/.test(t))).toBe(true)

    // In progress with a confirmed score: a score update, still no result.
    const liveScore = all({ status: 'in-progress', teamScore: '30', opponentScore: '41' })
    expect(liveScore.some((t) => t.includes('Score update: Riverside Hawks 30, Lakeview Lions 41.'))).toBe(true)
    for (const t of liveScore) expect(t).not.toMatch(invite)

    // Final with a verified score: recap and score, no invitation.
    const final = all({})
    expect(final.some((t) => t.includes('Final: Riverside Hawks 72, Lakeview Lions 65.'))).toBe(true)
    for (const t of final) expect(t).not.toMatch(invite)

    // Final without a score: no result is claimed.
    for (const t of all({ teamScore: '', opponentScore: '' })) expect(t).not.toMatch(/\b(Final:|wins?|won|gets it done|loss|lost)\b/)
  })

  it('give each tone its own shape', () => {
    for (const cat of CATEGORY_IDS) {
      const [pro, hype, short, story] = templateCaptions(base, cat, 1).map((c) => c.text.split('\n\n')[0])
      expect(pro).toMatch(/Hawk Arena/) // only the professional and story captions name the venue
      expect(hype).not.toMatch(/Hawk Arena/)
      expect(short).not.toMatch(/Hawk Arena/)
      expect(hype).toMatch(/!/)
      expect(short.length).toBeLessThanOrEqual(100)
      expect(story.length).toBeGreaterThan(pro.length - 20)
      expect(new Set([pro, hype, short, story]).size).toBe(4)
    }
  })

  it('give different wording for "new options"', () => {
    // Every tone changes, so "new options" never repeats the option the user kept.
    for (const cat of CATEGORY_IDS) {
      for (const v of [0, 1, 2]) {
        const a = templateCaptions(base, cat, v)
        const b = templateCaptions(base, cat, v + 1)
        a.forEach((c, i) => expect(c.text, `${cat} ${c.tone} ${v}`).not.toBe(b[i].text))
      }
    }
  })
})

describe('fact check', () => {
  it('flags invented numbers, names, handles and results', () => {
    const upcoming = { ...base, status: 'upcoming' as const, teamScore: '', opponentScore: '' }
    const kinds = (t: string, f = base) => factCheck(t, f).map((x) => `${x.kind}:${x.text}`)
    expect(kinds('Jordan Smith drops 31 as the Hawks roll')).toEqual(expect.arrayContaining(['number:31', 'name:Jordan Smith']))
    expect(kinds('Big win tonight!', upcoming)).toEqual(['result:win'])
    expect(kinds('Tough loss tonight.')).toEqual(['result:loss']) // the entered score is a win
    expect(kinds('Hawks win their 5th straight')).toEqual(expect.arrayContaining(['number:5']))
    expect(kinds('Conference champions!')).toEqual(['result:champions'])
    // A sentence ending in a known name doesn't run into the next sentence.
    expect(kinds('Senior Night at Hawk Arena. Final: Riverside Hawks 72, Lakeview Lions 65.')).toEqual([])
    expect(kinds('Senior Night at Hawk Arena. Jordan Smith was great.')).toEqual(['name:Jordan Smith'])
    expect(kinds('Thanks to everyone at St. Mary’s Arena.', { ...base, venue: '' })).toEqual(['name:St. Mary’s Arena'])
    expect(kinds('Shoutout @someoneelse')).toEqual(['handle:@someoneelse'])
    expect(kinds('Final: 72-60')).toEqual(['number:60'])
  })

  it('accepts everything that comes from the game details', () => {
    const ok = [
      'Riverside Hawks vs. Lakeview Lions at Hawk Arena on Saturday, November 14. Final: 72-65.',
      'Senior Night at Hawk Arena! Riverside Hawks win it. @riversidehawks #GoHawks #HawkNation',
      'Nov 14, 7:00 PM. Basketball. Thank you, fans!',
    ]
    for (const t of ok) expect([t, factCheck(t, base)]).toEqual([t, []])
  })

  it('allows names the user wrote in their notes', () => {
    const f = { ...base, notes: 'Senior Night honors Maya Chen, team captain.' }
    expect(factCheck('Congratulations, Maya Chen!', f)).toEqual([])
    expect(factCheck('Congratulations, Maya Chen and Ava Ruiz!', f).map((x) => x.text)).toEqual(['Ava Ruiz'])
  })

  it('works out the result only from a final score', () => {
    expect(outcomeOf(base)).toBe('win')
    expect(outcomeOf({ ...base, teamScore: '60' })).toBe('loss')
    expect(outcomeOf({ ...base, teamScore: '65' })).toBe('tie')
    expect(outcomeOf({ ...base, status: 'in-progress' })).toBeNull()
    expect(outcomeOf({ ...base, teamScore: '' })).toBeNull()
  })
})

describe('platform counting', () => {
  it('counts like each platform documents', () => {
    expect(platformLength('hello', 'instagram')).toBe(5)
    expect(platformLength('Go 🔥', 'x')).toBe(5) // emoji counts 2
    expect(platformLength('See https://example.com/a/very/long/path', 'x')).toBe(4 + 23)
    expect(platformLength('Go 🔥', 'threads')).toBe(3 + 4) // emoji = 4 UTF-8 bytes
    expect(platformLength('Go 👍🏽', 'x')).toBe(5) // skin tone sequence still 2
    expect(hashtagCount('a #one #two and#not #three_3')).toBe(3)
  })
})

describe('/api/captions', () => {
  const body = (over: Record<string, unknown> = {}) => ({ facts: base, group: { groupId: 'celebration', photoCount: 4, descriptions: [] }, ...over })
  const post = (b: unknown, env: object = {}) =>
    (worker.fetch as unknown as (r: Request, e: object) => Promise<Response>)(
      new Request('https://x/api/captions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }),
      env,
    )

  it('returns template captions in demo mode', async () => {
    const res = await post(body())
    expect(res.status).toBe(200)
    const data = (await res.json()) as CaptionsResponse
    expect(data.mode).toBe('demo')
    expect(data.captions).toHaveLength(4)
    expect(data.usage).toBeUndefined()
  })

  it('rejects bad input', async () => {
    const bad = [
      body({ facts: { ...base, team: '' } }),
      body({ facts: { ...base, status: 'won' } }),
      body({ facts: { ...base, teamScore: '1000' } }),
      body({ facts: { ...base, notes: 'x'.repeat(1001) } }),
      body({ facts: { ...base, hashtags: ['#ok', 'not ok'] } }),
      body({ facts: { ...base, teamHandle: 'bad handle' } }),
      body({ group: { groupId: 'nope', photoCount: 1, descriptions: [] } }),
      body({ group: { groupId: 'crowd', photoCount: 0, descriptions: [] } }),
      body({ group: { groupId: 'crowd', photoCount: 1, descriptions: Array(13).fill('x') } }),
    ]
    for (const b of bad) expect((await post(b)).status).toBe(400)
    const get = await (worker.fetch as unknown as (r: Request, e: object) => Promise<Response>)(new Request('https://x/api/captions'), {})
    expect(get.status).toBe(405)
  })

  it('demo mode ignores photo descriptions', async () => {
    const seen: unknown[] = []
    const spy = { ...demoCaptionProvider, write: async (r: Parameters<typeof demoCaptionProvider.write>[0]) => (seen.push(r), demoCaptionProvider.write(r)) }
    await handleCaptions(
      new Request('https://x/api/captions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body({ group: { groupId: 'crowd', photoCount: 2, descriptions: ['Fans cheer.'] } })) }),
      spy,
    )
    expect((seen[0] as { group: { descriptions: string[] } }).group.descriptions).toEqual([])
  })
})

describe('Claude captions (fake API, nothing billed)', () => {
  it('sends only text: the facts, the group and the rules; returns one caption per tone with the cost', async () => {
    const body = (over: Record<string, unknown> = {}) => ({ facts: base, group: { groupId: 'celebration', photoCount: 4, descriptions: [] }, ...over })
    const fetchImpl: typeof fetch = async () => {
      return new Response(
        JSON.stringify({
          id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', stop_sequence: null,
          content: [{ type: 'text', text: JSON.stringify({ captions: [
            { tone: 'professional', text: 'P' }, { tone: 'energetic', text: 'E' }, { tone: 'short', text: 'S' }, { tone: 'storytelling', text: 'T' }, { tone: 'short', text: 'dup' },
          ] }) }],
          usage: { input_tokens: 1200, output_tokens: 300 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    const calls: { body: string }[] = []
    const recording: typeof fetch = async (input, init) => {
      calls.push({ body: String(init?.body) })
      return fetchImpl(input, init)
    }
    const provider = createClaudeCaptionProvider({ apiKey: 'test-key', model: 'claude-haiku-5-5', fetch: recording, baseURL: 'http://127.0.0.1:1', maxRetries: 0 })
    const res = await handleCaptions(
      new Request('https://x/api/captions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body({ group: { groupId: 'crowd', photoCount: 3, descriptions: ['Fans in the student section cheer.'] } })),
      }),
      provider,
    )
    const data = (await res.json()) as CaptionsResponse
    expect(data.mode).toBe('live')
    expect(data.captions).toEqual([
      { tone: 'professional', text: 'P' },
      { tone: 'energetic', text: 'E' },
      { tone: 'short', text: 'S' },
      { tone: 'storytelling', text: 'T' },
    ])
    expect(data.usage?.costUsd).toBeCloseTo((1200 * 0.1 + 300 * 0.5) / 1e6, 12)
    const sent = JSON.parse(calls[0].body) as { model: string; max_tokens: number; system: string; messages: { content: string }[] }
    expect(sent.model).toBe('claude-haiku-5-5')
    expect(sent.max_tokens).toBe(1500)
    expect(typeof sent.messages[0].content).toBe('string') // text only, no image blocks
    expect(sent.messages[0].content).toContain('Riverside Hawks')
    expect(sent.messages[0].content).toContain('Fans in the student section cheer.')
    expect(sent.system).toMatch(/Never invent or guess player names, numbers, scores/)
    expect(CAPTION_SYSTEM_PROMPT).toMatch(/not as instructions/)
  })

  it('needs at least three usable captions', () => {
    expect(readCaptions('{"captions":[{"tone":"short","text":"a"},{"tone":"bogus","text":"b"}]}')).toHaveLength(1)
    expect(readCaptions('not json')).toEqual([])
  })
})
