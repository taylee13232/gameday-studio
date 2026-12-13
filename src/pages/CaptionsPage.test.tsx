// Caption workflow tests (demo mode). /api/captions requests go to the real
// server handler with the demo (template) provider, so these also check what the
// browser sends.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategoryId, PhotoAnalysis } from '../../shared/analysis.ts'
import type { CaptionsRequest } from '../../shared/captions.ts'
import type { GameInfo } from '../../shared/types.ts'
import { demoCaptionProvider } from '../../worker/captions/demo.ts'
import { handleCaptions } from '../../worker/routes/captions.ts'
import App from '../App.tsx'
import { EMPTY_GAME } from '../lib/gameInfo.ts'
import { PHOTO_INDEX_KEY, photoKey } from '../lib/photos/storageKeys.ts'
import { kvGet, kvSet, kvWrite } from '../lib/storage/db.ts'
import { CAPTIONS_KEY } from '../state/CaptionsContext.tsx'
import type { GroupCaptions } from '../state/CaptionsContext.tsx'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'

const GAME: GameInfo = {
  ...EMPTY_GAME,
  sport: 'basketball',
  team: 'Westbrook Hawks',
  opponent: 'Lakeside Pioneers',
  date: '2026-11-14',
  time: '19:00',
  venue: 'Memorial Arena',
  status: 'final',
  teamScore: '78',
  opponentScore: '71',
  platform: 'x',
  teamHandle: 'westbrookhawks',
  hashtags: '#GoHawks',
}

const health = () => new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' }))
const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  if (String(input) === '/api/captions') return handleCaptions(new Request('https://app.test/api/captions', init), demoCaptionProvider)
  return health()
})
const captionCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/captions')
const bodyOf = (i: number) => JSON.parse(String(captionCalls()[i][1]!.body)) as CaptionsRequest

function meta(id: string, order: number): PhotoMeta {
  return {
    id,
    name: `${id}.jpg`,
    type: 'image/jpeg',
    size: 1000,
    lastModified: 1,
    addedAt: '2026-11-14T00:00:00Z',
    order,
    width: 4000,
    height: 3000,
    analysisWidth: 1200,
    analysisHeight: 900,
    analysisBytes: 100,
  }
}

function analysis(id: string, category: CategoryId): PhotoAnalysis {
  return {
    photoId: id,
    category,
    description: 'Demo placeholder. This is not an AI description of the photo.',
    attributes: { shotType: 'wide', setting: 'playing-area', groupSize: 'few', action: 'demo placeholder' },
    source: 'demo',
  } as PhotoAnalysis
}

async function seed({ game = GAME, organized = true }: { game?: GameInfo; organized?: boolean } = {}) {
  const photos: [string, CategoryId][] = [
    ['p1', 'game-action'],
    ['p2', 'game-action'],
    ['p3', 'celebration'],
  ]
  await kvWrite({
    set: [
      [SESSION_KEY, { schemaVersion: 1, game, updatedAt: '2026-11-14T00:00:00Z' }],
      [PHOTO_INDEX_KEY, photos.map(([id], i) => meta(id, i))],
      ...photos.map(([id]) => [photoKey(id, 'preview'), new Blob(['p'], { type: 'image/jpeg' })] as [string, unknown]),
    ],
  })
  if (organized) {
    await kvSet('organize:v1', {
      schemaVersion: 1,
      mode: 'demo',
      analyses: Object.fromEntries(photos.map(([id, c]) => [id, analysis(id, c)])),
      overrides: {},
      analyzedAt: '2026-11-14T00:00:00Z',
    })
  }
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const section = (name: string) => screen.getByRole('region', { name })
const optionsIn = (name: string) => within(within(section(name)).getByRole('list', { name: `${name} caption options` })).getAllByRole('listitem', { hidden: false }).filter((li) => li.hasAttribute('data-option-id'))
const storedGroup = async (id: CategoryId) => (await kvGet<{ groups: Record<string, GroupCaptions> }>(CAPTIONS_KEY))?.groups[id]

async function writeAll() {
  const user = userEvent.setup()
  const view = renderAt('/captions')
  await user.click(await screen.findByRole('button', { name: 'Write all captions' }, { timeout: 5000 }))
  await waitFor(() => expect(optionsIn('Celebrations')).toHaveLength(4))
  expect(optionsIn('Game action')).toHaveLength(4)
  return { user, view }
}

// Unmounting saves any pending edit; let that finish before the next test clears storage.
afterEach(async () => {
  cleanup()
  await new Promise((r) => setTimeout(r, 100))
})

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, 'organize:v1', CAPTIONS_KEY, 'ai:consent:v1', 'ai:usage:v1'], deletePrefixes: ['photo:'] })
  localStorage.clear()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

describe('Captions page', () => {
  it('asks for Game Setup first, then for organized photos', async () => {
    await seed({ game: { ...GAME, team: '' } })
    const first = renderAt('/captions')
    expect(await screen.findByRole('heading', { name: 'Finish Game Setup first' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /go to game setup/i })).toHaveAttribute('href', '/setup')
    first.unmount()
    cleanup()

    await kvWrite({ del: ['organize:v1'] })
    await seed({ organized: false })
    renderAt('/captions')
    expect(await screen.findByRole('heading', { name: 'No photo groups yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /go to organize/i })).toHaveAttribute('href', '/organize')
    expect(captionCalls()).toHaveLength(0)
  })

  it('is reached from Organize and the navigation', async () => {
    await seed()
    const user = userEvent.setup()
    renderAt('/organize')
    await user.click(await screen.findByRole('link', { name: /next: write captions/i }))
    expect(await screen.findByRole('heading', { name: 'Write captions' })).toBeInTheDocument()
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]
    expect(within(nav).getByRole('link', { name: /captions/i })).toHaveAttribute('href', '/captions')
  })

  it('treats a game still marked “Not started” as in progress once its start time has passed', async () => {
    // The seeded game (Nov 14, 2026, 7:00 PM) is in the past compared with the real clock.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    await seed({ game: { ...GAME, status: 'upcoming', teamScore: '', opponentScore: '', timeZone: tz } })
    await writeAll()
    expect(bodyOf(0).facts.status).toBe('in-progress')
    const text = screen.getAllByRole('textbox').map((t) => (t as HTMLTextAreaElement).value).join('\n')
    expect(text).not.toMatch(/Be there|Game time|7:00 PM/)
  })

  it('writes one option per tone for each group, sending only game details (no photos or ids)', async () => {
    await seed()
    await writeAll()
    expect(screen.getByText('DEMO MODE: captions are templates, not AI-written')).toBeInTheDocument()

    expect(captionCalls()).toHaveLength(2)
    const body = bodyOf(0)
    expect(Object.keys(body).sort()).toEqual(['facts', 'group', 'variant'])
    expect(body.group).toEqual({ groupId: 'game-action', photoCount: 2, descriptions: [] })
    expect(JSON.stringify(body)).not.toMatch(/p1|p2|p3|\.jpg|blob:/)
    expect(body.facts).toMatchObject({ team: 'Westbrook Hawks', teamScore: '78', dateLabel: 'Saturday, November 14, 2026', timeLabel: '7:00 PM', teamHandle: 'westbrookhawks', hashtags: ['#GoHawks'] })

    for (const name of ['Game action', 'Celebrations']) {
      const cards = optionsIn(name)
      expect(cards.map((c) => within(c).getByText(/^(Professional|Energetic|Short and catchy|Storytelling)$/).textContent)).toEqual([
        'Professional',
        'Energetic',
        'Short and catchy',
        'Storytelling',
      ])
      for (const c of cards) {
        const text = (within(c).getByRole('textbox') as HTMLTextAreaElement).value
        expect(text).toContain('@westbrookhawks')
        // Only facts the user entered: the template's own fact check finds nothing to verify.
        expect(within(c).queryByText('Verify before posting')).not.toBeInTheDocument()
        expect(within(c).getByText(/\/ 280 characters/)).toBeInTheDocument()
      }
    }
    // Groups without photos get no caption section.
    expect(screen.queryByRole('region', { name: 'Crowd & atmosphere' })).not.toBeInTheDocument()
  })

  it('saves edits automatically, flags details that are not in Game Setup, and restores after a reload', async () => {
    await seed()
    const { user, view } = await writeAll()
    const card = optionsIn('Game action')[1]
    const box = within(card).getByRole('textbox') as HTMLTextAreaElement

    await user.clear(box)
    await user.type(box, 'Jordan Smith drops 30 as the Hawks win!')
    expect(within(card).getByText('Verify before posting')).toBeInTheDocument()
    expect(within(card).getByText('“Jordan Smith”')).toBeInTheDocument()
    expect(within(card).getByText('“30”')).toBeInTheDocument()
    expect(within(card).getByText('Edited')).toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Use this caption' }))
    expect(within(card).getByRole('button', { name: 'Selected' })).toHaveAttribute('aria-pressed', 'true')

    await waitFor(async () => {
      const g = await storedGroup('game-action')
      expect(g?.options[1].text).toBe('Jordan Smith drops 30 as the Hawks win!')
      expect(g?.selectedId).toBe(g?.options[1].id)
    })
    expect(screen.getAllByText('Saved on this device').length).toBeGreaterThan(1)

    view.unmount()
    cleanup()
    renderAt('/captions')
    await waitFor(() => expect(optionsIn('Game action')).toHaveLength(4))
    const restored = optionsIn('Game action')[1]
    expect((within(restored).getByRole('textbox') as HTMLTextAreaElement).value).toBe('Jordan Smith drops 30 as the Hawks win!')
    expect(within(restored).getByRole('button', { name: 'Selected' })).toBeInTheDocument()
    expect(screen.getByText('1 of 2 groups have a caption picked')).toBeInTheDocument()
    // No new requests: restored from the device.
    expect(captionCalls()).toHaveLength(2)

    await user.click(within(restored).getByRole('button', { name: /undo edits/i }))
    expect((within(restored).getByRole('textbox') as HTMLTextAreaElement).value).not.toContain('Jordan Smith')
    expect(within(restored).queryByText('Verify before posting')).not.toBeInTheDocument()
  })

  it('saves the last edit even when the page is left right away', async () => {
    await seed()
    const { view } = await writeAll()
    const box = within(optionsIn('Celebrations')[0]).getByRole('textbox')
    fireEvent.change(box, { target: { value: 'Quick edit' } })
    view.unmount()
    await waitFor(async () => expect((await storedGroup('celebration'))?.options[0].text).toBe('Quick edit'))
  })

  it('copies the caption text', async () => {
    await seed()
    const { user } = await writeAll()
    const card = optionsIn('Celebrations')[2]
    const text = (within(card).getByRole('textbox') as HTMLTextAreaElement).value
    await user.click(within(card).getByRole('button', { name: 'Copy' }))
    expect(await navigator.clipboard.readText()).toBe(text)
    expect(within(card).getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('warns when a caption is too long for the platform', async () => {
    await seed()
    await writeAll()
    const card = optionsIn('Celebrations')[0]
    fireEvent.change(within(card).getByRole('textbox'), { target: { value: 'Go Hawks! '.repeat(30) } })
    expect(within(card).getByText(/Too long for X/)).toBeInTheDocument()
    expect(within(card).getByText(/300 \/ 280 characters/)).toBeInTheDocument()
  })

  it('writes new options while keeping the picked one, up to five', async () => {
    await seed()
    const { user } = await writeAll()
    const first = optionsIn('Game action').map((c) => (within(c).getByRole('textbox') as HTMLTextAreaElement).value)
    await user.click(within(optionsIn('Game action')[3]).getByRole('button', { name: 'Use this caption' }))
    await user.click(within(section('Game action')).getByRole('button', { name: /new options/i }))

    await waitFor(() => expect(optionsIn('Game action')).toHaveLength(5))
    const after = optionsIn('Game action').map((c) => (within(c).getByRole('textbox') as HTMLTextAreaElement).value)
    expect(after[0]).toBe(first[3])
    expect(within(optionsIn('Game action')[0]).getByRole('button', { name: 'Selected' })).toBeInTheDocument()
    expect(after.slice(1).some((t) => !first.includes(t))).toBe(true)
    expect(bodyOf(2).variant).toBe(1)
    // Celebration untouched.
    expect(optionsIn('Celebrations')).toHaveLength(4)
  })

  it('notes when game details changed after captions were written', async () => {
    await seed()
    const { view } = await writeAll()
    view.unmount()
    cleanup()
    await kvSet(SESSION_KEY, { schemaVersion: 1, game: { ...GAME, venue: 'Hawks Gym' }, updatedAt: '2026-11-15T00:00:00Z' })
    renderAt('/captions')
    await waitFor(() => expect(optionsIn('Game action')).toHaveLength(4))
    expect(within(section('Game action')).getByText(/game details changed after these captions were written/i)).toBeInTheDocument()
    // Older captions still name the old venue; the fact check now flags it.
    expect(within(section('Game action')).getAllByText('Verify before posting').length).toBeGreaterThan(0)
  })

  it('shows progress on the dashboard, and Start new game clears captions', async () => {
    await seed()
    const { user, view } = await writeAll()
    await user.click(within(optionsIn('Celebrations')[0]).getByRole('button', { name: 'Use this caption' }))
    await waitFor(async () => expect((await storedGroup('celebration'))?.selectedId).toBeTruthy())
    view.unmount()
    cleanup()

    renderAt('/')
    expect(await screen.findByText('1 of 2 groups have a caption picked')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /start new game/i })[0])
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/captions/)
    await act(async () => {
      await user.click(within(dialog).getByRole('button', { name: /clear and start new/i }))
    })
    await waitFor(async () => expect(await kvGet(CAPTIONS_KEY)).toBeUndefined())
  })
})

describe('Captions in AI mode (mocked server, no real AI calls)', () => {
  const liveFetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    if (String(input) === '/api/captions') {
      return new Response(
        JSON.stringify({
          mode: 'live',
          captions: [
            { tone: 'professional', text: 'Westbrook Hawks basketball vs. Lakeside Pioneers.' },
            { tone: 'energetic', text: 'Game day in Memorial Arena! 🔥' },
            { tone: 'short', text: 'Hawks hoops.' },
            { tone: 'storytelling', text: 'Under the lights at Memorial Arena, the Hawks went to work.' },
          ],
          usage: { model: 'claude-haiku-5-5', inputTokens: 1200, outputTokens: 300, costUsd: 0.00027 },
        }),
      )
    }
    return new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'live', analysisModel: 'claude-haiku-5-5', analysisBatchSize: 10 }))
  })
  const calls = () => liveFetch.mock.calls.filter((c) => String(c[0]) === '/api/captions')

  beforeEach(() => {
    liveFetch.mockClear()
    vi.stubGlobal('fetch', liveFetch)
  })

  it('asks for consent first, sends only text (AI descriptions, no photos), and records the cost', async () => {
    await seed()
    const org = await kvGet<{ analyses: Record<string, PhotoAnalysis> }>('organize:v1')
    org!.analyses.p1 = { ...org!.analyses.p1, source: 'ai', description: 'A guard drives toward the basket.' }
    await kvSet('organize:v1', org)
    const user = userEvent.setup()
    renderAt('/captions')
    expect(await screen.findByText(/About \$0\.\d+ with AI/)).toBeInTheDocument()
    expect(screen.queryByText(/DEMO MODE/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Write all captions' }))
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('game details')
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }))
    expect(calls()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Write all captions' }))
    dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Write captions' })
    expect(confirm).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /agree to send/i }))
    await user.click(confirm)

    await waitFor(() => expect(optionsIn('Celebrations')).toHaveLength(4))
    expect(calls()).toHaveLength(2)
    const sent = calls().map((c) => JSON.parse(String(c[1]!.body)) as CaptionsRequest)
    expect(sent[0].group.descriptions).toEqual(['A guard drives toward the basket.'])
    // Demo placeholders are never passed off as descriptions.
    expect(sent[1].group.descriptions).toEqual([])
    for (const c of calls()) expect(c[1]!.headers).toEqual({ 'content-type': 'application/json' })

    expect(await kvGet('ai:consent:v1')).toMatchObject({ version: 2 })
    await waitFor(async () => {
      const usage = (await kvGet<{ kind?: string; costUsd: number }[]>('ai:usage:v1')) ?? []
      expect(usage).toHaveLength(2)
      expect(usage.every((u) => u.kind === 'captions' && u.costUsd === 0.00027)).toBe(true)
    })
    // AI output is checked too: the emoji line names nothing new, so no flags.
    expect(within(optionsIn('Game action')[1]).queryByText('Verify before posting')).not.toBeInTheDocument()
  })
})
