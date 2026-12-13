// Organize with AI (live mode) from the app's side. The server is simulated, so
// no real AI requests are made. Server-side behavior is tested in worker/live.test.ts.
import { render, screen, waitFor, within, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnalyzeResponse } from '../../shared/analysis.ts'
import { demoProvider } from '../../worker/ai/demo.ts'
import App from '../App.tsx'
import { kvGet, kvWrite } from '../lib/storage/db.ts'
import { PHOTO_INDEX_KEY } from '../lib/photos/storageKeys.ts'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'

const processImage = vi.hoisted(() => vi.fn())
vi.mock('../lib/photos/process.ts', () => ({ processImage, ImageDecodeError: class ImageDecodeError extends Error {} }))

interface Sent {
  meta: { photos: Record<string, unknown>[] }
  images: Record<string, unknown>
}

let live = true
let sent: Sent[] = []
let jsonCalls = 0
/** Per-request behavior for live calls; default: all succeed. */
let behave: (n: number, ids: string[]) => Promise<Response> | Response = (_n, ids) => okResponse(ids)

function okResponse(ids: string[], failedIds: string[] = []): Response {
  const body: AnalyzeResponse = {
    mode: 'live',
    results: ids
      .filter((id) => !failedIds.includes(id))
      .map((id) => ({
        photoId: id,
        category: 'celebration',
        description: 'Players celebrate together near midcourt.',
        attributes: { shotType: 'medium', setting: 'playing-area', groupSize: 'few', action: 'team celebration' },
        source: 'ai',
      })),
    failed: failedIds.map((id) => ({ id, reason: 'x' })),
    usage: { model: 'claude-haiku-5-5', inputTokens: 10_000, outputTokens: 1000, costUsd: 0.0015 },
  }
  return new Response(JSON.stringify(body))
}

const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input)
  if (url === '/api/health') {
    return new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: live ? 'live' : 'demo', analysisModel: 'claude-haiku-5-5', analysisBatchSize: 10 }))
  }
  if (url === '/api/analyze') {
    if (typeof init?.body === 'string') {
      jsonCalls++
      const photos = (JSON.parse(init.body) as { photos: { id: string; width: number; height: number }[] }).photos
      return new Response(JSON.stringify({ mode: 'demo', ...(await demoProvider.analyze(photos)) }))
    }
    const form = init!.body as FormData
    const meta = JSON.parse(String(form.get('meta'))) as Sent['meta']
    const images: Record<string, unknown> = {}
    for (const [k, v] of form.entries()) if (k !== 'meta') images[k] = v
    sent.push({ meta, images })
    const ids = meta.photos.map((p) => String(p.id))
    return behave(sent.length, ids)
  }
  return new Response('{}', { status: 404 })
})

let n = 0
const photo = (name: string) => new File([`c-${name}`], name, { type: 'image/jpeg', lastModified: 1_700_000_000_000 + ++n })
const names = (count: number, prefix = 'shot') => Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}.jpg`)

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

async function addPhotos(list: string[], total = list.length) {
  const user = userEvent.setup({ applyAccept: false })
  renderAt('/upload')
  await screen.findByRole('heading', { name: 'Game photos' })
  await waitFor(() => expect(screen.getByRole('button', { name: /choose photos|add photos/i })).toBeEnabled())
  await user.upload(document.getElementById('photo-input') as HTMLInputElement, list.map(photo))
  await waitFor(async () => expect((await kvGet<PhotoMeta[]>(PHOTO_INDEX_KEY)) ?? []).toHaveLength(total))
  cleanup()
  return user
}

async function openOrganize(user: ReturnType<typeof userEvent.setup>) {
  renderAt('/organize')
  const btn = await screen.findByRole('button', { name: live ? 'Organize with AI' : 'Organize photos (demo)' })
  await waitFor(() => expect(btn).toBeEnabled())
  await user.click(btn)
}

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, 'organize:v1', 'ai:consent:v1', 'ai:usage:v1'], deletePrefixes: ['photo:'] })
  localStorage.clear()
  live = true
  sent = []
  jsonCalls = 0
  behave = (_n, ids) => okResponse(ids)
  processImage.mockReset()
  processImage.mockImplementation(async () => ({
    width: 4000,
    height: 3000,
    analysis: new Blob(['analysis-jpeg-bytes'], { type: 'image/jpeg' }),
    analysisWidth: 1200,
    analysisHeight: 900,
    preview: new Blob(['preview'], { type: 'image/jpeg' }),
  }))
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

describe('Organize with AI', () => {
  it('asks for consent with the facts about sharing, and sends nothing if cancelled', async () => {
    const user = await addPhotos(names(3))
    await openOrganize(user)
    const dialog = await screen.findByRole('dialog', { name: 'Send photos to Anthropic for AI analysis?' })
    expect(dialog).toHaveTextContent('resized copy')
    expect(dialog).toHaveTextContent('Your original photos stay on this device')
    expect(dialog).toHaveTextContent('deleted within 30 days')
    expect(dialog).toHaveTextContent('aren’t used to train AI models by default')
    expect(dialog).toHaveTextContent('never who is in it')
    expect(dialog).toHaveTextContent(/Estimated cost: about \$0\.00\d+/)
    expect(dialog).toHaveTextContent('3 photos in 1 request to Claude Haiku 5.5')
    expect(within(dialog).getByRole('link', { name: /data retention/i })).toHaveAttribute('href', expect.stringContaining('privacy.claude.com'))

    const send = within(dialog).getByRole('button', { name: 'Send 3 photos' })
    expect(send).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(sent).toHaveLength(0)
    expect(await kvGet('ai:consent:v1')).toBeUndefined()
  })

  it('after agreeing, sends resized copies in batches of 10, shows AI groups, and records the real cost', async () => {
    const user = await addPhotos(names(12))
    await openOrganize(user)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('12 photos in 2 requests')
    await user.click(within(dialog).getByRole('checkbox', { name: /I agree to send resized photo copies/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Send 12 photos' }))

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^View shot-/ })).toHaveLength(12))
    expect(sent.map((s) => s.meta.photos.length).sort()).toEqual([10, 2])
    expect(jsonCalls).toBe(0)
    for (const s of sent) {
      for (const p of s.meta.photos) {
        expect(Object.keys(p).sort()).toEqual(['height', 'id', 'width'])
        expect(p).toMatchObject({ width: 1200, height: 900 }) // the resized copy, not the 4000 px original
        const img = s.images[`image:${String(p.id)}`]
        expect(img).toBeInstanceOf(Blob)
        expect(await (img as Blob).text()).toBe('analysis-jpeg-bytes') // the stored analysis copy
      }
      expect(Object.keys(s.images)).toHaveLength(s.meta.photos.length)
    }

    expect(screen.queryByText('DEMO MODE: results are not AI-generated')).not.toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Celebrations photos' })
    expect(within(list).getAllByText('team celebration · medium')).toHaveLength(12)

    // Real cost from reported usage: 2 requests x $0.0015.
    expect(screen.getByText('$0.0030 spent on this device')).toBeInTheDocument()
    const usage = await kvGet<{ costUsd: number; runId: string }[]>('ai:usage:v1')
    expect(usage).toHaveLength(2)
    expect(new Set(usage!.map((u) => u.runId)).size).toBe(1)
    expect(await kvGet('ai:consent:v1')).toMatchObject({ version: 1 })
  })

  it('does not ask for consent again, and sends only photos added later', async () => {
    let user = await addPhotos(names(2))
    await openOrganize(user)
    const first = await screen.findByRole('dialog')
    await user.click(within(first).getByRole('checkbox'))
    await user.click(within(first).getByRole('button', { name: 'Send 2 photos' }))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^View shot-/ })).toHaveLength(2))
    cleanup()

    user = await addPhotos(['late.jpg'], 3)
    renderAt('/organize')
    expect(await screen.findByText('1 photo isn’t organized yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Organize with AI' }))
    const second = await screen.findByRole('dialog', { name: 'Organize 1 photo with AI?' })
    expect(within(second).queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(within(second).getByRole('button', { name: 'Send 1 photo' }))
    await screen.findByRole('button', { name: 'View late.jpg' })
    expect(sent.at(-1)!.meta.photos.map((p) => p.id)).toHaveLength(1)
  })

  it('replaces demo placeholder groups with AI results when AI is connected later', async () => {
    live = false
    const user = await addPhotos(names(3))
    await openOrganize(user)
    await screen.findByRole('button', { name: 'View shot-1.jpg' })
    expect(screen.getByText('DEMO MODE: results are not AI-generated')).toBeInTheDocument()
    cleanup()

    live = true
    renderAt('/organize')
    expect(await screen.findByText(/3 photos are not organized with AI yet \(they have demo placeholder groups\)/)).toBeInTheDocument()
    expect(screen.queryByText('DEMO MODE: results are not AI-generated')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Organize with AI' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Send 3 photos' }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Celebrations photos' })).getAllByRole('button', { name: /^View / })).toHaveLength(3))
    const saved = await kvGet<{ analyses: Record<string, { source: string }> }>('organize:v1')
    expect(Object.values(saved!.analyses).every((a) => a.source === 'ai')).toBe(true)
  })

  it('shows the server’s error, saves nothing, and records no cost when the AI key is rejected', async () => {
    behave = () => new Response(JSON.stringify({ ok: false, code: 'ai-auth', error: 'The AI service didn’t accept the server’s API key.' }), { status: 502 })
    const user = await addPhotos(names(2))
    await openOrganize(user)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Send 2 photos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('didn’t accept the server’s API key')
    expect(await kvGet('organize:v1')).toBeUndefined()
    expect((await kvGet<unknown[]>('ai:usage:v1')) ?? []).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Organize with AI' })).toBeEnabled()
  })

  it('keeps photos that failed waiting, so they can be tried again', async () => {
    behave = (_n, ids) => okResponse(ids, [ids[0]])
    const user = await addPhotos(names(3))
    await openOrganize(user)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Send 3 photos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('1 photo couldn’t be analyzed. It’s still waiting to be organized')
    expect(screen.getByText('1 photo isn’t organized yet.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^View shot-/ })).toHaveLength(2)
  })

  it('Stop ends a run and keeps batches that already finished', async () => {
    behave = (call, ids) =>
      call === 1
        ? okResponse(ids)
        : new Promise<Response>((_resolve, reject) => {
            const form = fetchMock.mock.calls.at(-1)![1] as RequestInit
            form.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
          })
    const user = await addPhotos(names(12))
    await openOrganize(user)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Send 12 photos' }))
    await screen.findByText(/Analyzing with AI: 10 of 12 photos/)
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Stopped. Photos analyzed before you stopped are kept.')
    expect(screen.getAllByRole('button', { name: /^View shot-/ })).toHaveLength(10)
    expect(screen.getByText('2 photos aren’t organized yet.')).toBeInTheDocument()
  })

  it('withdrawing agreement means the next run asks again', async () => {
    const user = await addPhotos(names(1))
    await openOrganize(user)
    let dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Send 1 photo' }))
    await screen.findByRole('button', { name: 'View shot-1.jpg' })

    await user.click(screen.getByText('AI cost and privacy'))
    await user.click(screen.getByRole('button', { name: 'Withdraw agreement' }))
    expect(await kvGet('ai:consent:v1')).toBeUndefined()

    await user.click(screen.getByRole('button', { name: /re-run/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Continue' }))
    dialog = await screen.findByRole('dialog', { name: 'Send photos to Anthropic for AI analysis?' })
    expect(within(dialog).getByRole('button', { name: 'Send 1 photo' })).toBeDisabled()
  })

  it('shows cost estimates for 30, 50, 100 and 200 photos, even in demo mode', async () => {
    live = false
    await addPhotos(names(1))
    renderAt('/organize')
    const panel = (await screen.findByText('AI cost and privacy')).closest('details')!
    expect(panel).toHaveTextContent('AI not connected')
    const table = within(panel).getByRole('table')
    const rows = within(table).getAllByRole('row').map((r) => r.textContent)
    expect(rows.slice(1, 5)).toEqual(['30$0.0072$0.012', '50$0.012$0.021', '100$0.024$0.041', '200$0.048$0.083'])
    expect(panel).toHaveTextContent('Demo mode makes no AI requests and costs nothing')
  })
})
