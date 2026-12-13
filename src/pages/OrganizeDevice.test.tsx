// On-device AI mode. The model itself is replaced by a fake here (it needs a real
// browser and a 64 MB download); the real model is checked in Chrome.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategoryId, PhotoAnalysis } from '../../shared/analysis.ts'
import { demoProvider } from '../../worker/ai/demo.ts'
import { handleAnalyze } from '../../worker/routes/analyze.ts'
import App from '../App.tsx'
import { classifyEmbedding, normalize } from '../lib/device/classify.ts'
import type { DeviceResult, PromptSets } from '../lib/device/classify.ts'
import { PHOTO_INDEX_KEY, photoKey } from '../lib/photos/storageKeys.ts'
import { kvGet, kvSet, kvWrite } from '../lib/storage/db.ts'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'

const device = vi.hoisted(() => ({
  load: vi.fn<(progress?: (p: { loadedBytes: number; totalBytes: number }) => void) => Promise<void>>(),
  classify: vi.fn<(id: string, image: Blob) => Promise<DeviceResult>>(),
  stop: vi.fn<() => void>(),
}))
vi.mock('../lib/device/deviceClassifier.ts', () => ({
  deviceSupported: () => true,
  loadDeviceModel: device.load,
  classifyOnDevice: device.classify,
  stopDevice: device.stop,
}))

const CATS: Record<string, CategoryId> = { p1: 'game-action', p2: 'crowd', p3: 'celebration' }
const result = (category: CategoryId): DeviceResult => ({ category, margin: 0.02, shotType: 'wide', setting: 'stands', groupSize: 'many' })
// Health answers demo; /api/analyze goes to the real handler with the demo provider (for the Demo Mode fallback).
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
  String(input) === '/api/analyze'
    ? handleAnalyze(new Request(new URL('/api/analyze', 'https://app.test'), init), demoProvider)
    : new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' })),
)

async function seed(analyses: Record<string, PhotoAnalysis> = {}) {
  await kvWrite({
    set: [
      [
        PHOTO_INDEX_KEY,
        Object.keys(CATS).map(
          (id, i): PhotoMeta => ({
            id,
            name: `${id}.jpg`,
            type: 'image/jpeg',
            size: 5_000_000,
            lastModified: 1,
            addedAt: '2026-11-14T00:00:00Z',
            order: i,
            width: 4000,
            height: 3000,
            analysisWidth: 1200,
            analysisHeight: 900,
            analysisBytes: 100,
          }),
        ),
      ],
      ...Object.keys(CATS).flatMap((id): [string, unknown][] => [
        [photoKey(id, 'preview'), new Blob(['preview'], { type: 'image/jpeg' })],
        [photoKey(id, 'analysis'), new Blob([`copy-${id}`], { type: 'image/jpeg' })],
        [photoKey(id, 'original'), new Blob([`original-${id}`], { type: 'image/jpeg' })],
      ]),
    ],
  })
  if (Object.keys(analyses).length) {
    await kvSet('organize:v1', { schemaVersion: 1, mode: 'live', analyses, overrides: {}, analyzedAt: '2026-11-14T00:00:00Z' })
  }
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

// The button stays disabled until photos and the notice flag have loaded.
async function deviceButton(name: string) {
  const panel = await screen.findByRole('region', { name: /on-device ai/i }, { timeout: 5000 })
  const button = within(panel).getByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 5000 })
  return button
}

const groupOf = (id: string) => screen.getByRole('button', { name: `View ${id}.jpg` }).closest('section')?.getAttribute('data-group-id')

afterEach(async () => {
  cleanup()
  await new Promise((r) => setTimeout(r, 50))
})

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, 'organize:v1', 'device:notice:v1'], deletePrefixes: ['photo:'] })
  localStorage.clear()
  device.load.mockReset().mockImplementation(async (progress?: (p: { loadedBytes: number; totalBytes: number }) => void) => {
    progress?.({ loadedBytes: 32 * 1024 * 1024, totalBytes: 64 * 1024 * 1024 })
  })
  device.classify.mockReset().mockImplementation(async (id: string) => result(CATS[id]))
  device.stop.mockReset()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

describe('On-device AI', () => {
  it('explains the download first, sorts photos in the browser, and labels the results', async () => {
    await seed()
    const user = userEvent.setup()
    renderAt('/organize')
    await user.click(await deviceButton('Organize on this device'))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Your photos stay on this device')
    expect(dialog).toHaveTextContent('about 64 MB')
    expect(dialog).toHaveTextContent('Hugging Face')
    expect(dialog).toHaveTextContent('83 of 98 (85%)')
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }))
    expect(device.load).not.toHaveBeenCalled()

    await user.click(await deviceButton('Organize on this device'))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Download model and organize 3 photos' }))

    await screen.findByText('ON-DEVICE AI (experimental)', undefined, { timeout: 5000 })
    expect(groupOf('p1')).toBe('game-action')
    expect(groupOf('p2')).toBe('crowd')
    expect(groupOf('p3')).toBe('celebration')
    expect(screen.queryByText(/DEMO MODE/)).not.toBeInTheDocument()

    // The resized copies are classified, never the originals, and nothing goes to the server.
    const sent = await Promise.all(device.classify.mock.calls.map(([, blob]) => blob.text()))
    expect(sent.sort()).toEqual(['copy-p1', 'copy-p2', 'copy-p3'])
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) !== '/api/health')).toHaveLength(0)

    const stored = await kvGet<{ mode: string; analyses: Record<string, PhotoAnalysis> }>('organize:v1')
    expect(stored?.mode).toBe('device')
    expect(Object.values(stored!.analyses).every((a) => a.source === 'device')).toBe(true)

    // Re-running asks first; the download notice is shown only once.
    await user.click(await deviceButton('Re-run on this device'))
    const rerun = await screen.findByRole('dialog')
    expect(rerun).toHaveTextContent('sorted again by the on-device AI')
    await user.click(within(rerun).getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(device.classify).toHaveBeenCalledTimes(6))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('never replaces Claude results', async () => {
    await seed({
      p1: {
        photoId: 'p1',
        category: 'bench',
        description: 'Players watch from the bench.',
        attributes: { shotType: 'medium', setting: 'bench', groupSize: 'few', action: 'watching' },
        source: 'ai',
      },
    })
    await kvSet('device:notice:v1', true)
    const user = userEvent.setup()
    renderAt('/organize')
    await user.click(await deviceButton('Organize 2 on this device'))
    await screen.findByText('ON-DEVICE AI (experimental)', undefined, { timeout: 5000 })
    expect(device.classify.mock.calls.map(([id]) => id).sort()).toEqual(['p2', 'p3'])
    expect(groupOf('p1')).toBe('bench')
  })

  it('reports a model that fails to load, and changes nothing', async () => {
    await seed()
    await kvSet('device:notice:v1', true)
    device.load.mockRejectedValue(new Error('no WebAssembly'))
    const user = userEvent.setup()
    renderAt('/organize')
    await user.click(await deviceButton('Organize on this device'))
    expect(await screen.findByRole('alert', undefined, { timeout: 5000 })).toHaveTextContent('On-device AI couldn’t load or run in this browser (no WebAssembly)')
    expect(await kvGet('organize:v1')).toBeUndefined()

    // Demo Mode is offered as the way out, and it works without the model.
    await user.click(screen.getByRole('button', { name: 'Use Demo Mode instead' }))
    await screen.findByText('DEMO MODE: results are not AI-generated', undefined, { timeout: 5000 })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(device.classify).not.toHaveBeenCalled()
    const stored = await kvGet<{ analyses: Record<string, PhotoAnalysis> }>('organize:v1')
    expect(Object.values(stored!.analyses).map((a) => a.source)).toEqual(['demo', 'demo', 'demo'])
  })

  it('makes on-device AI the default, with Demo Mode as a labeled fallback', async () => {
    await seed()
    renderAt('/organize')
    const deviceOption = await screen.findByRole('region', { name: /on-device ai/i }, { timeout: 5000 })
    expect(deviceOption).toHaveTextContent('Recommended')
    expect(deviceOption).toHaveTextContent('about 64 MB')
    expect(deviceOption).toHaveTextContent('Photos aren’t uploaded')
    const main = within(deviceOption).getByRole('button', { name: 'Organize on this device' })
    expect(main.className).toContain('bg-volt')

    const demo = screen.getByRole('region', { name: /demo mode/i })
    expect(demo).toHaveTextContent('Doesn’t analyze photos')
    expect(demo).toHaveTextContent('doesn’t look at them')
    expect(within(demo).getByRole('button', { name: 'Organize in Demo Mode' }).className).not.toContain('bg-volt')
    // Nothing is labeled as demo results before anything runs.
    expect(screen.queryByText(/DEMO MODE/)).not.toBeInTheDocument()
  })

  it('offers new photos to the on-device AI first, and keeps moves when re-run', async () => {
    await seed({ p1: { photoId: 'p1', category: 'bench', description: 'x', attributes: { shotType: 'wide', setting: 'stands', groupSize: 'many', action: '' }, source: 'device' } })
    await kvSet('device:notice:v1', true)
    const user = userEvent.setup()
    renderAt('/organize')
    const pending = await screen.findByText('2 new photos aren’t organized yet.', undefined, { timeout: 5000 })
    const bar = pending.parentElement!
    expect(within(bar).getByRole('button', { name: 'Use Demo Mode' })).toBeInTheDocument()
    const organizeNew = within(bar).getByRole('button', { name: 'Organize 2 on this device' })
    await waitFor(() => expect(organizeNew).toBeEnabled())
    await user.click(organizeNew)
    await waitFor(() => expect(groupOf('p2')).toBe('crowd'))
    expect(device.classify.mock.calls.map(([id]) => id).sort()).toEqual(['p2', 'p3'])

    // A manual move survives an on-device re-run.
    await user.click(screen.getByRole('checkbox', { name: 'Select p2.jpg' }))
    await user.selectOptions(screen.getByRole('combobox', { name: /move selected photos to/i }), 'other')
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(groupOf('p2')).toBe('other')
    await user.click(screen.getByRole('button', { name: 'Re-run' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(device.classify).toHaveBeenCalledTimes(5))
    await waitFor(() => expect(screen.queryByText(/Analyzing on this device/)).not.toBeInTheDocument())
    expect(groupOf('p2')).toBe('other')
    expect(groupOf('p1')).toBe('game-action')
  })

  it('can be stopped, keeping photos already sorted', async () => {
    await seed()
    await kvSet('device:notice:v1', true)
    let release: () => void = () => undefined
    device.classify.mockImplementation(async (id: string) => {
      if (id === 'p1') return result('game-action')
      await new Promise<void>((_, reject) => {
        release = () => reject(new Error('Stopped.'))
      })
      return result('crowd')
    })
    device.stop.mockImplementation(() => release())
    const user = userEvent.setup()
    renderAt('/organize')
    await user.click(await deviceButton('Organize on this device'))
    await screen.findByText(/Analyzing on this device: 1 of 3 photos/, undefined, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /stop/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Stopped. Photos analyzed before you stopped are kept.')
    expect(device.stop).toHaveBeenCalled()
    await waitFor(async () => expect(Object.keys((await kvGet<{ analyses: object }>('organize:v1'))?.analyses ?? {})).toEqual(['p1']))
  })
})

describe('classifying an image embedding', () => {
  // Tiny 3-dimensional stand-in for CLIP's 512 dimensions.
  const prompts: PromptSets = {
    model: 'test',
    revision: 'test',
    sets: {
      category: { 'game-action': [1, 0, 0], crowd: [0, 1, 0], celebration: [0, 0, 1], coaching: [-1, 0, 0], bench: [0, -1, 0], other: [0, 0, -1] },
      shotType: { wide: [0, 1, 0], medium: [1, 0, 0], 'close-up': [0, 0, 1] },
      setting: { 'playing-area': [1, 0, 0], sideline: [0, 0, 1], bench: [0, -1, 0], stands: [0, 1, 0], other: [0, 0, -1] },
      groupSize: { one: [0, 0, 1], few: [1, 0, 0], many: [0, 1, 0] },
    },
  }

  it('picks the closest description in each set', () => {
    expect(classifyEmbedding([0.2, 0.9, 0.1], prompts)).toMatchObject({ category: 'crowd', shotType: 'wide', setting: 'stands', groupSize: 'many' })
    expect(classifyEmbedding([5, 1, 0], prompts).category).toBe('game-action')
  })

  it('reports how close the top two categories were', () => {
    const r = classifyEmbedding([1, 1, 0], prompts)
    expect(r.margin).toBeCloseTo(0, 5)
    expect(classifyEmbedding([1, 0, 0], prompts).margin).toBeCloseTo(1, 5)
  })

  it('normalizes vectors', () => {
    expect(normalize([3, 4])).toEqual([0.6, 0.8])
    expect(normalize([0, 0])).toEqual([0, 0])
  })
})
