// Upload flow tests. Real image decoding/resizing needs a real browser, so
// processImage is replaced with a stand-in here; it is tested in Chrome separately.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { kvGet, kvWrite } from '../lib/storage/db.ts'
import { PHOTO_INDEX_KEY, photoKey } from '../lib/photos/storageKeys.ts'
import { MAX_FILE_BYTES } from '../lib/photos/rules.ts'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'

const processImage = vi.hoisted(() => vi.fn())
vi.mock('../lib/photos/process.ts', () => ({
  processImage,
  ImageDecodeError: class ImageDecodeError extends Error {},
}))

function fakeProcessed() {
  return {
    width: 4000,
    height: 3000,
    analysis: new Blob(['analysis-bytes'], { type: 'image/jpeg' }),
    analysisWidth: 1200,
    analysisHeight: 900,
    preview: new Blob(['preview-bytes'], { type: 'image/jpeg' }),
  }
}

let fileCounter = 0
function photo(name: string, opts: { type?: string; size?: number } = {}): File {
  const f = new File([`content-of-${name}`], name, { type: opts.type ?? 'image/jpeg', lastModified: 1_700_000_000_000 + ++fileCounter })
  if (opts.size !== undefined) Object.defineProperty(f, 'size', { value: opts.size })
  return f
}

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' })))

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

async function uploadReady() {
  await screen.findByRole('heading', { name: 'Game photos' })
  await waitFor(() => expect(screen.getByRole('button', { name: /choose photos|add photos/i })).toBeEnabled())
  return document.getElementById('photo-input') as HTMLInputElement
}

async function index(): Promise<PhotoMeta[]> {
  return (await kvGet<PhotoMeta[]>(PHOTO_INDEX_KEY)) ?? []
}

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, 'organize:v1'], deletePrefixes: ['photo:'] })
  localStorage.clear()
  processImage.mockReset()
  processImage.mockImplementation(async () => fakeProcessed())
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

describe('Upload page', () => {
  it('explains that photos stay on the device', async () => {
    renderAt('/upload')
    await uploadReady()
    expect(screen.getByText('Your photos stay on this device.')).toBeInTheDocument()
    expect(screen.getByText(/adding photos here doesn’t send them anywhere/i)).toBeInTheDocument()
  })

  it('adds several photos at once, saves them on the device, and restores them after a refresh', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const first = renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('tipoff.jpg'), photo('dunk.jpg'), photo('crowd.png', { type: 'image/png' })])

    const grid = await screen.findByRole('list', { name: 'Uploaded photos' })
    await waitFor(() => expect(within(grid).getAllByRole('button', { name: /^view /i })).toHaveLength(3))
    expect(screen.getByText(/3 of 200 photos/)).toBeInTheDocument()

    const saved = await index()
    expect(saved.map((m) => m.name)).toEqual(['tipoff.jpg', 'dunk.jpg', 'crowd.png'])
    const id = saved[0].id
    expect(await kvGet(photoKey(id, 'original'))).toBeInstanceOf(Blob)
    expect(await kvGet(photoKey(id, 'analysis'))).toBeInstanceOf(Blob)
    expect(await kvGet(photoKey(id, 'preview'))).toBeInstanceOf(Blob)
    expect(saved[0]).toMatchObject({ width: 4000, height: 3000, analysisWidth: 1200, analysisHeight: 900 })

    first.unmount()
    renderAt('/upload')
    const grid2 = await screen.findByRole('list', { name: 'Uploaded photos' })
    expect(within(grid2).getAllByRole('button', { name: /^view /i })).toHaveLength(3)
    expect(within(grid2).getByText('dunk.jpg')).toBeInTheDocument()
  })

  it('never contacts the network while adding photos', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('a.jpg'), photo('b.jpg')])
    await waitFor(async () => expect(await index()).toHaveLength(2))
    const urls = fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))
    expect(urls.every((u) => u === '/api/health')).toBe(true)
  })

  it('removes a single photo from the screen and from storage', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('keep.jpg'), photo('drop.jpg')])
    await waitFor(async () => expect(await index()).toHaveLength(2))
    const dropId = (await index()).find((m) => m.name === 'drop.jpg')!.id

    await user.click(screen.getByRole('button', { name: 'Remove drop.jpg' }))
    await waitFor(() => expect(screen.queryByText('drop.jpg')).not.toBeInTheDocument())
    expect((await index()).map((m) => m.name)).toEqual(['keep.jpg'])
    expect(await kvGet(photoKey(dropId, 'original'))).toBeUndefined()
    expect(await kvGet(photoKey(dropId, 'analysis'))).toBeUndefined()
  })

  it('rejects unsupported, empty, oversized and duplicate files with reasons', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    const dup = photo('same.jpg')
    await user.upload(input, [dup])
    await waitFor(async () => expect(await index()).toHaveLength(1))

    await user.upload(input, [
      photo('roster.pdf', { type: 'application/pdf' }),
      photo('empty.jpg', { size: 0 }),
      photo('huge.jpg', { size: MAX_FILE_BYTES + 1 }),
      dup,
    ])
    const alert = await screen.findByText('4 files weren’t added')
    const box = alert.closest('[role="alert"]') as HTMLElement
    expect(within(box).getByText(/not a supported photo type/i)).toBeInTheDocument()
    expect(within(box).getByText(/file is empty/i)).toBeInTheDocument()
    expect(within(box).getByText(/larger than 50 mb/i)).toBeInTheDocument()
    expect(within(box).getByText(/already added/i)).toBeInTheDocument()
    expect(await index()).toHaveLength(1)
    expect(processImage).toHaveBeenCalledTimes(1)
  })

  it('stops at the 200-photo limit', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    const files = Array.from({ length: 202 }, (_, i) => photo(`p${i}.jpg`))
    await user.upload(input, files)
    expect(await screen.findByText('2 files weren’t added')).toBeInTheDocument()
    expect(screen.getAllByText(/limit is 200 photos per game/i)).toHaveLength(2)
    await waitFor(async () => expect(await index()).toHaveLength(200), { timeout: 10_000 })
  }, 20_000)

  it('shows a clear error when a photo can’t be processed, and saves nothing for it', async () => {
    const user = userEvent.setup({ applyAccept: false })
    processImage.mockImplementationOnce(async () => {
      throw new Error('This browser can’t open this file.')
    })
    renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('broken.heic', { type: 'image/heic' }), photo('fine.jpg')])
    expect(await screen.findByText(/can’t open this file/i)).toBeInTheDocument()
    await waitFor(async () => expect((await index()).map((m) => m.name)).toEqual(['fine.jpg']))
    // The failed photo can be dismissed.
    await user.click(screen.getByRole('button', { name: 'Remove broken.heic' }))
    expect(screen.queryByText('broken.heic')).not.toBeInTheDocument()
  })

  it('"Remove all" asks first, then clears every photo', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('a.jpg'), photo('b.jpg')])
    await waitFor(async () => expect(await index()).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: /remove all/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove all' }))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Uploaded photos' })).not.toBeInTheDocument())
    expect(await index()).toHaveLength(0)
  })

  it('"Start new game" also removes the photos', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const first = renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('a.jpg')])
    await waitFor(async () => expect(await index()).toHaveLength(1))
    const id = (await index())[0].id
    first.unmount()

    renderAt('/')
    await user.click((await screen.findAllByRole('button', { name: /start new game/i }))[0])
    await user.click(screen.getByRole('button', { name: /clear and start new/i }))
    await waitFor(async () => expect(await index()).toHaveLength(0))
    expect(await kvGet(photoKey(id, 'original'))).toBeUndefined()
  })

  it('opens a full-size viewer that moves between photos and closes with Escape', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderAt('/upload')
    const input = await uploadReady()
    await user.upload(input, [photo('one.jpg'), photo('two.jpg')])
    await waitFor(async () => expect(await index()).toHaveLength(2))

    await user.click(screen.getByRole('button', { name: 'View one.jpg' }))
    const dialog = await screen.findByRole('dialog', { name: 'one.jpg' })
    expect(within(dialog).getByText(/1 of 2 · 4000 × 3000/)).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByRole('img', { name: 'one.jpg' })).toBeInTheDocument())
    await user.keyboard('{ArrowRight}')
    expect(await screen.findByRole('dialog', { name: 'two.jpg' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
