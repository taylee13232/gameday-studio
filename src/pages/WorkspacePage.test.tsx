// Final workspace tests: building posts, saving, and the exported ZIP's contents.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategoryId } from '../../shared/analysis.ts'
import type { GameInfo } from '../../shared/types.ts'
import App from '../App.tsx'
import { EMPTY_GAME } from '../lib/gameInfo.ts'
import { PHOTO_INDEX_KEY, photoKey } from '../lib/photos/storageKeys.ts'
import { kvGet, kvSet, kvWrite } from '../lib/storage/db.ts'
import { CAPTIONS_KEY } from '../state/CaptionsContext.tsx'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { SESSION_KEY } from '../state/SessionContext.tsx'
import { WORKSPACE_KEY } from '../state/WorkspaceContext.tsx'

const downloads = vi.hoisted(() => [] as { blob: Blob; name: string }[])
vi.mock('../lib/download.ts', () => ({ downloadBlob: (blob: Blob, name: string) => downloads.push({ blob, name }) }))

const GAME: GameInfo = {
  ...EMPTY_GAME,
  sport: 'basketball',
  team: 'Westbrook Hawks',
  opponent: 'Lakeside Pioneers',
  date: '2026-11-14',
  status: 'final',
  teamScore: '78',
  opponentScore: '71',
  platform: 'instagram',
  teamHandle: 'westbrookhawks',
}
const MB = 1024 * 1024

/** p1–p3 game action, p4 celebration (no caption picked). */
const PHOTOS: { id: string; name: string; group: CategoryId; size: number }[] = [
  { id: 'p1', name: 'IMG_0001.jpg', group: 'game-action', size: 3 * MB },
  { id: 'p2', name: 'IMG_0002.jpg', group: 'game-action', size: 9 * MB },
  { id: 'p3', name: 'IMG_0003.HEIC', group: 'game-action', size: 2 * MB },
  { id: 'p4', name: 'IMG_0004.jpg', group: 'celebration', size: 1 * MB },
]

async function seed(game = GAME) {
  await kvWrite({
    set: [
      [SESSION_KEY, { schemaVersion: 1, game, updatedAt: '2026-11-14T00:00:00Z' }],
      [
        PHOTO_INDEX_KEY,
        PHOTOS.map((p, i): PhotoMeta => ({
          id: p.id,
          name: p.name,
          type: 'image/jpeg',
          size: p.size,
          lastModified: 1,
          addedAt: '2026-11-14T00:00:00Z',
          order: i,
          width: 4000,
          height: 3000,
          analysisWidth: 1200,
          analysisHeight: 900,
          analysisBytes: 200_000,
        })),
      ],
      ...PHOTOS.flatMap((p): [string, unknown][] => [
        [photoKey(p.id, 'preview'), new Blob(['preview'], { type: 'image/jpeg' })],
        [photoKey(p.id, 'original'), new Blob([`original-${p.id}`])],
        [photoKey(p.id, 'analysis'), new Blob([`copy-${p.id}`], { type: 'image/jpeg' })],
      ]),
      [
        'organize:v1',
        {
          schemaVersion: 1,
          mode: 'demo',
          overrides: {},
          analyzedAt: '2026-11-14T00:00:00Z',
          analyses: Object.fromEntries(
            PHOTOS.map((p) => [
              p.id,
              {
                photoId: p.id,
                category: p.group,
                description: 'Demo placeholder. This is not an AI description of the photo.',
                attributes: { shotType: 'wide', setting: 'playing-area', groupSize: 'few', action: 'demo placeholder' },
                source: 'demo',
              },
            ]),
          ),
        },
      ],
      [
        CAPTIONS_KEY,
        {
          schemaVersion: 1,
          groups: {
            'game-action': {
              options: [
                { id: 'o1', tone: 'professional', text: 'Game action from Westbrook Hawks vs. Lakeside Pioneers.', original: 'x', source: 'template' },
                { id: 'o2', tone: 'short', text: 'Locked in.', original: 'Locked in.', source: 'template' },
              ],
              selectedId: 'o1',
              photoIds: ['p1', 'p2', 'p3'],
              factsKey: '',
              variant: 0,
              writtenAt: '2026-11-14T00:00:00Z',
            },
            celebration: {
              options: [{ id: 'o3', tone: 'short', text: 'Big energy.', original: 'Big energy.', source: 'template' }],
              selectedId: null,
              photoIds: ['p4'],
              factsKey: '',
              variant: 0,
              writtenAt: '2026-11-14T00:00:00Z',
            },
          },
        },
      ],
    ],
  })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const post = (label: string) => screen.getByRole('region', { name: label })
const photoOrder = (label: string) =>
  within(within(post(label)).getByRole('list', { name: `${label} post photos` }))
    .getAllByRole('listitem')
    .map((li) => li.getAttribute('data-photo-id'))

async function openWorkspace() {
  const user = userEvent.setup()
  const view = renderAt('/workspace')
  await screen.findByRole('region', { name: 'Game action' }, { timeout: 5000 })
  return { user, view }
}

/** Reads a stored (uncompressed) ZIP: name -> text. */
async function unzip(blob: Blob): Promise<Record<string, string>> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(buf.buffer)
  const end = buf.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  const out: Record<string, string> = {}
  const dec = new TextDecoder()
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50)
    const size = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const local = view.getUint32(p + 42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    out[name] = dec.decode(buf.subarray(dataStart, dataStart + size))
    p += 46 + nameLen
  }
  return out
}

// Unmounting saves any pending edit; let that finish before the next test clears storage.
afterEach(async () => {
  cleanup()
  await new Promise((r) => setTimeout(r, 100))
})

beforeEach(async () => {
  await kvWrite({ del: [PHOTO_INDEX_KEY, SESSION_KEY, 'organize:v1', CAPTIONS_KEY, WORKSPACE_KEY], deletePrefixes: ['photo:'] })
  localStorage.clear()
  downloads.length = 0
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' }))))
})

describe('Final workspace', () => {
  it('explains what is missing before there are posts', async () => {
    await kvSet(SESSION_KEY, { schemaVersion: 1, game: GAME, updatedAt: '2026-11-14T00:00:00Z' })
    renderAt('/workspace')
    expect(await screen.findByRole('heading', { name: 'No posts yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /go to organize/i })).toHaveAttribute('href', '/organize')
  })

  it('is reached from Captions, and makes one post per group with its picked caption', async () => {
    await seed()
    const user = userEvent.setup()
    renderAt('/captions')
    await user.click(await screen.findByRole('link', { name: /next: build posts/i }, { timeout: 5000 }))
    await screen.findByRole('region', { name: 'Game action' })

    expect(screen.getByText('1 of 2 posts ready to export')).toBeInTheDocument()
    expect(within(post('Game action')).getByRole('textbox', { name: 'Caption' })).toHaveValue('Game action from Westbrook Hawks vs. Lakeside Pioneers.')
    expect(photoOrder('Game action')).toEqual(['p1', 'p2', 'p3'])
    expect(within(post('Celebrations')).getByText('No caption picked for this group yet.')).toBeInTheDocument()
    expect(within(post('Celebrations')).getByRole('link', { name: /pick a caption/i })).toHaveAttribute('href', '/captions')
    expect(screen.getByText(/1 post has no caption/)).toBeInTheDocument()
  })

  it('reorders, removes and restores photos and posts, and keeps the changes after a reload', async () => {
    await seed()
    const { user, view } = await openWorkspace()
    const ga = () => post('Game action')

    await user.click(within(ga()).getByRole('button', { name: 'Make IMG_0003.HEIC the cover' }))
    expect(photoOrder('Game action')).toEqual(['p3', 'p1', 'p2'])
    await user.click(within(ga()).getByRole('button', { name: 'Move IMG_0001.jpg later' }))
    expect(photoOrder('Game action')).toEqual(['p3', 'p2', 'p1'])
    await user.click(within(ga()).getByRole('button', { name: 'Remove IMG_0002.jpg from this post' }))
    expect(photoOrder('Game action')).toEqual(['p3', 'p1'])
    expect(within(ga()).getByText('Not in this post (1)')).toBeInTheDocument()
    await user.click(within(ga()).getByRole('button', { name: 'Move Game action post down' }))
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('data-post-id')).filter(Boolean)).toEqual(['celebration', 'game-action'])
    await user.click(within(ga()).getByRole('checkbox', { name: 'I’ve posted this' }))

    await waitFor(async () => expect(await kvGet(WORKSPACE_KEY)).toMatchObject({ order: ['celebration', 'game-action'] }))
    view.unmount()
    cleanup()

    const { user: u2 } = await openWorkspace()
    expect(photoOrder('Game action')).toEqual(['p3', 'p1'])
    expect(within(post('Game action')).getByText('Posted')).toBeInTheDocument()
    await u2.click(within(post('Game action')).getByText('Not in this post (1)'))
    await u2.click(within(post('Game action')).getByRole('button', { name: 'Add IMG_0002.jpg back' }))
    expect(photoOrder('Game action')).toEqual(['p3', 'p2', 'p1'])
  })

  it('edits the picked caption in place', async () => {
    await seed()
    const { user } = await openWorkspace()
    const box = within(post('Game action')).getByRole('textbox', { name: 'Caption' })
    await user.clear(box)
    await user.type(box, 'Final from Memorial Arena, Hawks win 80-71')
    expect(within(post('Game action')).getByText('Verify before posting')).toBeInTheDocument()
    await waitFor(async () => {
      const c = await kvGet<{ groups: Record<string, { options: { id: string; text: string }[] }> }>(CAPTIONS_KEY)
      expect(c?.groups['game-action'].options.find((o) => o.id === 'o1')?.text).toBe('Final from Memorial Arena, Hawks win 80-71')
    })
  })

  it('warns about Instagram limits for originals, and the warnings go away for the smaller copies', async () => {
    await seed()
    const { user } = await openWorkspace()
    const ga = post('Game action')
    expect(within(ga).getByText(/1 original is over Instagram’s 8 MB limit/)).toBeInTheDocument()
    expect(within(ga).getByText(/1 original isn’t in a format Instagram accepts \(JPEG\)/)).toBeInTheDocument()
    expect(screen.getByText(/about 14 MB/)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Smaller copies' }))
    expect(within(post('Game action')).queryByText(/Instagram’s|Instagram accepts/)).not.toBeInTheDocument()
    expect(screen.getByText(/about 586 KB/)).toBeInTheDocument()
  })

  it('exports a ZIP with a folder per post, photos in order, and the captions', async () => {
    await seed()
    const { user } = await openWorkspace()
    await user.click(within(post('Game action')).getByRole('button', { name: 'Make IMG_0002.jpg the cover' }))
    await user.click(screen.getByRole('button', { name: 'Export 1 post' }))
    await screen.findByText(/Downloaded GameDay Westbrook Hawks vs Lakeside Pioneers 2026-11-14\.zip/)

    expect(downloads).toHaveLength(1)
    const files = await unzip(downloads[0].blob)
    expect(Object.keys(files)).toEqual([
      '01 Game action/01 IMG_0002.jpg',
      '01 Game action/02 IMG_0001.jpg',
      '01 Game action/03 IMG_0003.heic',
      '01 Game action/caption.txt',
      'captions.txt',
    ])
    expect(files['01 Game action/01 IMG_0002.jpg']).toBe('original-p2')
    expect(files['01 Game action/caption.txt']).toBe('Game action from Westbrook Hawks vs. Lakeside Pioneers.')
    expect(files['captions.txt']).toContain('Westbrook Hawks vs. Lakeside Pioneers, Saturday, November 14, 2026')
    expect(files['captions.txt']).toContain('original files, including any camera and location data')
    expect(files['captions.txt']).not.toContain('Big energy')
    await waitFor(async () => expect((await kvGet<{ lastExportAt?: string }>(WORKSPACE_KEY))?.lastExportAt).toBeTruthy())

    // Smaller copies: JPEG names and the stored copies, not the originals.
    await user.click(screen.getByRole('radio', { name: 'Smaller copies' }))
    await user.click(within(post('Game action')).getByRole('button', { name: 'Download post (ZIP)' }))
    await waitFor(() => expect(downloads).toHaveLength(2))
    const copies = await unzip(downloads[1].blob)
    expect(downloads[1].name).toBe('GameDay Westbrook Hawks vs Lakeside Pioneers 2026-11-14 Game action.zip')
    expect(copies['01 Game action/03 IMG_0003.jpg']).toBe('copy-p3')
    expect(copies['captions.txt']).toContain('camera and location data removed')
  })

  it('Share to Instagram copies the caption, hands over the photos in order, and says posting is manual', async () => {
    await seed()
    const { user } = await openWorkspace()
    await user.click(within(post('Game action')).getByRole('button', { name: 'Share to Instagram' }))
    const dialog = await screen.findByRole('dialog', { name: /Share “Game action” to Instagram/ })
    expect(dialog).toHaveTextContent('can’t post to Instagram for you')
    expect(dialog).toHaveTextContent('you publish the post yourself')
    await within(dialog).findByText('Caption copied. You’ll paste it in Instagram.')
    expect(await navigator.clipboard.readText()).toBe('Game action from Westbrook Hawks vs. Lakeside Pioneers.')

    // No share menu in this browser: saving is the main action.
    const list = await within(dialog).findByRole('list', { name: 'Photos in this post' })
    expect(within(dialog).queryByRole('button', { name: 'Share photos' })).not.toBeInTheDocument()
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent?.replace(/Save$/, '').trim())).toEqual([
      '01 IMG_0001.jpg',
      '02 IMG_0002.jpg',
      '03 IMG_0003.heic',
    ])
    await user.click(within(list).getByRole('button', { name: 'Save 02 IMG_0002.jpg' }))
    expect(downloads.map((d) => d.name)).toEqual(['02 IMG_0002.jpg'])
    expect(await downloads[0].blob.text()).toBe('original-p2')
    await user.click(within(dialog).getByRole('button', { name: 'Save all photos' }))
    await waitFor(() => expect(downloads).toHaveLength(4), { timeout: 4000 })
    expect(downloads.slice(1).map((d) => d.name)).toEqual(['01 IMG_0001.jpg', '02 IMG_0002.jpg', '03 IMG_0003.heic'])

    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('uses the share menu when the browser can share files', async () => {
    const shared: File[][] = []
    Object.assign(navigator, {
      canShare: () => true,
      share: async (d: { files: File[] }) => void shared.push(d.files),
    })
    try {
      await seed()
      const { user } = await openWorkspace()
      await user.click(screen.getByRole('radio', { name: 'Smaller copies' }))
      await user.click(within(post('Game action')).getByRole('button', { name: 'Share to Instagram' }))
      const dialog = await screen.findByRole('dialog')
      await user.click(await within(dialog).findByRole('button', { name: 'Share photos' }))
      expect(shared).toHaveLength(1)
      expect(shared[0].map((f) => [f.name, f.type])).toEqual([
        ['01 IMG_0001.jpg', 'image/jpeg'],
        ['02 IMG_0002.jpg', 'image/jpeg'],
        ['03 IMG_0003.jpg', 'image/jpeg'],
      ])
      expect(await shared[0][2].text()).toBe('copy-p3')
    } finally {
      Reflect.deleteProperty(navigator, 'canShare')
      Reflect.deleteProperty(navigator, 'share')
    }
  })

  it('leaves out posts that are switched off', async () => {
    await seed()
    const { user } = await openWorkspace()
    await user.click(within(post('Game action')).getByRole('checkbox', { name: 'Include in export' }))
    expect(screen.getByRole('button', { name: 'Export 0 posts' })).toBeDisabled()
  })

  it('shows progress on the dashboard, and Start new game clears the workspace', async () => {
    await seed()
    const { user, view } = await openWorkspace()
    await user.click(within(post('Game action')).getByRole('checkbox', { name: 'I’ve posted this' }))
    await waitFor(async () => expect(await kvGet(WORKSPACE_KEY)).toBeTruthy())
    view.unmount()
    cleanup()

    renderAt('/')
    expect(await screen.findByText('1 post ready to export', {}, { timeout: 5000 })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /start new game/i })[0])
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('posts')
    await user.click(within(dialog).getByRole('button', { name: /clear and start new/i }))
    await waitFor(async () => expect(await kvGet(WORKSPACE_KEY)).toBeUndefined())
  })
})
