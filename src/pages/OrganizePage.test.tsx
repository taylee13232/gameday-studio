// Organize flow tests (demo mode). /api/analyze requests go to the real server handler,
// so these also check what the browser sends to the server.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORIES } from '../../shared/analysis.ts'
import { demoProvider } from '../../worker/ai/demo.ts'
import { handleAnalyze } from '../../worker/routes/analyze.ts'
import App from '../App.tsx'
import { kvGet, kvWrite } from '../lib/storage/db.ts'
import { PHOTO_INDEX_KEY } from '../lib/photos/storageKeys.ts'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'

const ORGANIZE_KEY = 'organize:v1'
const label = (id: string) => CATEGORIES.find((c) => c.id === id)!.label

const processImage = vi.hoisted(() => vi.fn())
vi.mock('../lib/photos/process.ts', () => ({
  processImage,
  ImageDecodeError: class ImageDecodeError extends Error {},
}))

// Same handler and provider the Worker uses for /api/analyze (see worker/worker.test.ts for the full Worker).
const health = () => new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' }))
let failAnalyze = false
const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  if (failAnalyze && String(input) === '/api/analyze') return new Response('{"ok":false,"error":"Server is busy."}', { status: 503 })
  if (String(input) === '/api/analyze') return handleAnalyze(new Request(new URL('/api/analyze', 'https://app.test'), init), demoProvider)
  return health()
})

let n = 0
const photo = (name: string) => new File([`content-${name}`], name, { type: 'image/jpeg', lastModified: 1_700_000_000_000 + ++n })

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

async function addPhotos(names: string[], total = names.length) {
  const user = userEvent.setup({ applyAccept: false })
  const view = renderAt('/upload')
  await screen.findByRole('heading', { name: 'Game photos' })
  await waitFor(() => expect(screen.getByRole('button', { name: /choose photos|add photos/i })).toBeEnabled())
  await user.upload(document.getElementById('photo-input') as HTMLInputElement, names.map(photo))
  await waitFor(async () => expect((await kvGet<PhotoMeta[]>(PHOTO_INDEX_KEY)) ?? []).toHaveLength(total))
  return { user, view }
}

/** Which group (by its label) a photo is shown in. */
function groupOf(name: string): string {
  const btn = screen.getByRole('button', { name: `View ${name}` })
  return btn.closest('ul')!.getAttribute('aria-label')!.replace(/ photos$/, '')
}

const analyzeCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/analyze')

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, ORGANIZE_KEY], deletePrefixes: ['photo:'] })
  localStorage.clear()
  failAnalyze = false
  processImage.mockReset()
  processImage.mockImplementation(async () => ({
    width: 4000,
    height: 3000,
    analysis: new Blob(['analysis-bytes'], { type: 'image/jpeg' }),
    analysisWidth: 1200,
    analysisHeight: 900,
    preview: new Blob(['preview-bytes'], { type: 'image/jpeg' }),
  }))
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

describe('Organize page', () => {
  it('asks for photos first when none are uploaded', async () => {
    renderAt('/organize')
    expect(await screen.findByRole('heading', { name: 'No photos yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /go to upload/i })).toHaveAttribute('href', '/upload')
  })

  it('organizes in demo mode, sending only photo ids and sizes, and labels results as demo', async () => {
    const { user } = await addPhotos(['tipoff.jpg', 'dunk.jpg', 'crowd.jpg', 'timeout.jpg'])
    await user.click(screen.getByRole('link', { name: /next: organize photos/i }))

    // Without on-device support (no Web Workers here), Demo Mode is the only option, and it says it doesn't look at photos.
    const demo = await screen.findByRole('region', { name: /demo mode/i })
    expect(demo).toHaveTextContent('Doesn’t analyze photos')
    expect(screen.getByRole('note')).toHaveTextContent('This browser can’t run on-device AI')
    expect(screen.queryByRole('region', { name: /on-device ai/i })).not.toBeInTheDocument()
    await user.click(within(demo).getByRole('button', { name: 'Organize in Demo Mode' }))
    await screen.findByRole('button', { name: 'View tipoff.jpg' })

    const calls = analyzeCalls()
    expect(calls).toHaveLength(1)
    const body = JSON.parse(String(calls[0][1]!.body)) as { photos: Record<string, unknown>[] }
    expect(body.photos).toHaveLength(4)
    for (const p of body.photos) {
      expect(Object.keys(p).sort()).toEqual(['height', 'id', 'width'])
      expect(p).toMatchObject({ width: 4000, height: 3000 })
    }
    expect(String(calls[0][1]!.body).length).toBeLessThan(1000) // no image data

    expect(screen.getByText('DEMO MODE: results are not AI-generated')).toBeInTheDocument()
    expect(screen.getByText(/4 photos in \d groups/)).toBeInTheDocument()
    for (const label of ['Game action', 'Celebrations', 'Coaching', 'Bench reactions', 'Crowd & atmosphere', 'Other']) {
      expect(screen.getByRole('heading', { name: new RegExp(label, 'i') })).toBeInTheDocument()
    }

    const saved = await kvGet<{ mode: string; analyses: Record<string, { source: string }> }>(ORGANIZE_KEY)
    expect(saved?.mode).toBe('demo')
    expect(Object.values(saved!.analyses).every((a) => a.source === 'demo')).toBe(true)
  })

  it('moves selected photos with the toolbar, keeps moves after a refresh, and undoes them', async () => {
    const { user, view } = await addPhotos(['a.jpg', 'b.jpg', 'c.jpg'])
    view.unmount()
    renderAt('/organize')
    await user.click(await screen.findByRole('button', { name: 'Organize in Demo Mode' }))
    await screen.findByRole('button', { name: 'View a.jpg' })

    const before = { a: groupOf('a.jpg'), b: groupOf('b.jpg') }
    const targetId = before.a === label('coaching') || before.b === label('coaching') ? 'other' : 'coaching'
    const target = label(targetId)
    expect(before.a === target && before.b === target).toBe(false)

    await user.click(screen.getByRole('checkbox', { name: 'Select a.jpg' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select b.jpg' }))
    expect(screen.getByText('selected').parentElement).toHaveTextContent('2 selected')
    await user.selectOptions(screen.getByLabelText('Move selected photos to'), targetId)
    await user.click(screen.getByRole('button', { name: 'Move' }))

    expect(groupOf('a.jpg')).toBe(target)
    expect(groupOf('b.jpg')).toBe(target)
    expect(screen.getByText(`Moved 2 photos to ${target}.`)).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText('2 selected')).not.toBeInTheDocument()
    const movedByUser = [before.a, before.b].filter((g) => g !== target).length
    expect(screen.getByText(new RegExp(`${movedByUser} moved by you`))).toBeInTheDocument()

    // Refresh: groups and moves come back from this device's storage, with no new server call.
    const callsBefore = analyzeCalls().length
    cleanup()
    renderAt('/organize')
    await screen.findByRole('button', { name: 'View a.jpg' })
    expect(groupOf('a.jpg')).toBe(target)
    expect(groupOf('b.jpg')).toBe(target)
    expect(analyzeCalls().length).toBe(callsBefore)

    await user.click(screen.getByRole('button', { name: /undo my moves/i }))
    expect(groupOf('a.jpg')).toBe(before.a)
    expect(groupOf('b.jpg')).toBe(before.b)
    expect(screen.queryByRole('button', { name: /undo my moves/i })).not.toBeInTheDocument()
  })

  it('re-running keeps the photos a user moved', async () => {
    const { user, view } = await addPhotos(['x.jpg', 'y.jpg'])
    view.unmount()
    renderAt('/organize')
    await user.click(await screen.findByRole('button', { name: 'Organize in Demo Mode' }))
    await screen.findByRole('button', { name: 'View x.jpg' })
    const target = groupOf('x.jpg') === label('other') ? 'bench' : 'other'
    await user.click(screen.getByRole('checkbox', { name: 'Select x.jpg' }))
    await user.selectOptions(screen.getByLabelText('Move selected photos to'), target)
    await user.click(screen.getByRole('button', { name: 'Move' }))
    const movedTo = groupOf('x.jpg')

    await user.click(screen.getByRole('button', { name: 'Re-run' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(analyzeCalls()).toHaveLength(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run' })).toBeEnabled())
    expect(groupOf('x.jpg')).toBe(movedTo)
  })

  it('offers to organize photos added later, sending only the new ones', async () => {
    const first = await addPhotos(['one.jpg'])
    first.view.unmount()
    renderAt('/organize')
    await first.user.click(await screen.findByRole('button', { name: 'Organize in Demo Mode' }))
    await screen.findByRole('button', { name: 'View one.jpg' })
    cleanup()

    const second = await addPhotos(['one-b.jpg'], 2)
    second.view.unmount()
    renderAt('/organize')
    expect(await screen.findByText('1 new photo isn’t organized yet.')).toBeInTheDocument()
    await second.user.click(screen.getByRole('button', { name: 'Organize new photos' }))
    await screen.findByRole('button', { name: 'View one-b.jpg' })
    const last = analyzeCalls().at(-1)!
    const body = JSON.parse(String(last[1]!.body)) as { photos: { id: string }[] }
    expect(body.photos).toHaveLength(1)
    expect(screen.queryByText(/new photo/)).not.toBeInTheDocument()
  })

  it('shows the server’s error and keeps the page usable', async () => {
    const { user, view } = await addPhotos(['err.jpg'])
    view.unmount()
    failAnalyze = true
    renderAt('/organize')
    await user.click(await screen.findByRole('button', { name: 'Organize in Demo Mode' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server is busy.')
    expect(screen.getByRole('button', { name: 'Organize in Demo Mode' })).toBeEnabled()
  })

  it('removing a photo also removes its group entry, and Start new game clears groups', async () => {
    const { user, view } = await addPhotos(['keep.jpg', 'gone.jpg'])
    view.unmount()
    renderAt('/organize')
    await user.click(await screen.findByRole('button', { name: 'Organize in Demo Mode' }))
    await screen.findByRole('button', { name: 'View gone.jpg' })
    const goneId = ((await kvGet<PhotoMeta[]>(PHOTO_INDEX_KEY)) ?? []).find((m) => m.name === 'gone.jpg')!.id

    await user.click(screen.getByRole('button', { name: 'View gone.jpg' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /remove/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'View gone.jpg' })).not.toBeInTheDocument())
    await waitFor(async () => expect((await kvGet<{ analyses: Record<string, unknown> }>(ORGANIZE_KEY))?.analyses[goneId]).toBeUndefined())

    cleanup()
    renderAt('/')
    await user.click(await screen.findByRole('button', { name: 'Start new game' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear and start new' }))
    await waitFor(async () => expect(await kvGet(ORGANIZE_KEY)).toBeUndefined())
  })
})
