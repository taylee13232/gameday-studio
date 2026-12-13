// End-to-end-style tests: render the real app, use it like a person would,
// and check what's saved on the (simulated) device.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import type { GameInfo } from '../shared/types.ts'
import { kvDelete, kvGet, kvSet } from './lib/storage/db.ts'
import { EMPTY_GAME } from './lib/gameInfo.ts'
import { BACKUP_KEY, SESSION_KEY } from './state/SessionContext.tsx'

interface Stored {
  schemaVersion: number
  game: GameInfo
  updatedAt: string
}

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** Waits until the app has finished loading saved data (form controls enabled). */
async function setupPageReady() {
  const team = await screen.findByRole('textbox', { name: /your team/i })
  await waitFor(() => expect(team).toBeEnabled())
  return team
}

beforeEach(async () => {
  await kvDelete(SESSION_KEY)
  localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: 'demo' }), { status: 200 })),
  )
})

describe('Dashboard', () => {
  it('shows the empty state and demo AI mode on a first visit', async () => {
    renderApp('/')
    expect(await screen.findByRole('heading', { name: /set up today’s game/i })).toBeInTheDocument()
    expect(screen.queryByText(/welcome back/i)).not.toBeInTheDocument()
    expect((await screen.findAllByText('AI: Demo mode')).length).toBeGreaterThan(0)
  })

  it('marks unbuilt stages as coming soon instead of linking to them', async () => {
    renderApp('/')
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]
    expect(within(nav).getByRole('link', { name: /game setup/i })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /upload/i })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /organize/i })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: /captions/i })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: /workspace/i })).not.toBeInTheDocument()
    expect(within(nav).getByText('Workspace').closest('[aria-disabled="true"]')).not.toBeNull()
  })
})

describe('Game Setup form', () => {
  it('saves entered information automatically and restores it after a refresh', async () => {
    const user = userEvent.setup()
    const first = renderApp('/setup')
    const team = await setupPageReady()

    await user.selectOptions(screen.getByRole('combobox', { name: /sport/i }), 'basketball')
    await user.type(team, 'Westbrook Hawks')
    await user.type(screen.getByRole('textbox', { name: /opponent/i }), 'Lakeside Pioneers')
    fireEvent.change(screen.getByLabelText(/game date/i), { target: { value: '2026-12-12' } })
    await user.type(screen.getByRole('textbox', { name: /venue/i }), 'Memorial Arena')
    await user.click(screen.getByRole('radio', { name: /away/i }))
    await user.click(screen.getByRole('radio', { name: /instagram/i }))

    // Saved on the device
    await waitFor(async () => {
      const stored = await kvGet<Stored>(SESSION_KEY)
      expect(stored?.game).toMatchObject({
        sport: 'basketball',
        team: 'Westbrook Hawks',
        opponent: 'Lakeside Pioneers',
        date: '2026-12-12',
        venue: 'Memorial Arena',
        homeAway: 'away',
        platform: 'instagram',
      })
    })
    expect((await screen.findAllByText(/saved on this device/i)).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Ready for photos' })).toBeInTheDocument()

    // "Refresh": throw away the app and start it again from storage.
    first.unmount()
    renderApp('/setup')
    const restoredTeam = await setupPageReady()
    expect(restoredTeam).toHaveValue('Westbrook Hawks')
    expect(screen.getByRole('textbox', { name: /opponent/i })).toHaveValue('Lakeside Pioneers')
    expect(screen.getByLabelText(/game date/i)).toHaveValue('2026-12-12')
    expect(screen.getByRole('combobox', { name: /sport/i })).toHaveValue('basketball')
    expect(screen.getByRole('radio', { name: /away/i })).toBeChecked()
    expect(screen.getByRole('radio', { name: /instagram/i })).toBeChecked()
  })

  it('saves immediately when the page is closed, without waiting for the autosave delay', async () => {
    const user = userEvent.setup()
    renderApp('/setup')
    const team = await setupPageReady()
    await user.type(team, 'Hawks')
    window.dispatchEvent(new Event('pagehide'))
    // Well under the 400 ms autosave delay:
    await waitFor(async () => expect((await kvGet<Stored>(SESSION_KEY))?.game.team).toBe('Hawks'), { timeout: 150 })
  })

  it('shows a required-field error only after the field is left empty', async () => {
    const user = userEvent.setup()
    renderApp('/setup')
    const team = await setupPageReady()
    expect(screen.queryByText('Enter your team name.')).not.toBeInTheDocument()
    await user.click(team)
    await user.tab()
    expect(await screen.findByText('Enter your team name.')).toBeInTheDocument()
    expect(team).toHaveAttribute('aria-invalid', 'true')
  })

  it('"Show what’s missing" reveals every missing required field', async () => {
    const user = userEvent.setup()
    renderApp('/setup')
    await setupPageReady()
    await user.click(screen.getByRole('button', { name: /show what’s missing/i }))
    for (const msg of ['Choose a sport.', 'Enter your team name.', 'Enter the opponent.', 'Choose the game date.', 'Choose a platform.']) {
      expect(screen.getByText(msg)).toBeInTheDocument()
    }
  })

  it('asks for scores only when the game is in progress or final', async () => {
    const user = userEvent.setup()
    renderApp('/setup')
    await setupPageReady()
    expect(screen.queryByRole('textbox', { name: /score/i })).not.toBeInTheDocument()
    expect(screen.getByText('None, so no score will be mentioned')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Final' }))
    const scores = screen.getAllByRole('textbox', { name: /score/i })
    expect(scores).toHaveLength(2)
    await user.type(scores[0], '7a2') // letters are ignored
    await user.type(scores[1], '68')
    expect(scores[0]).toHaveValue('72')
    expect(screen.getByText('72–68 (final)')).toBeInTheDocument()
  })

  it('"Next" leads to photo upload', async () => {
    renderApp('/setup')
    await setupPageReady()
    expect(screen.getByRole('link', { name: /next: upload photos/i })).toHaveAttribute('href', '/upload')
  })
})

describe('Returning and starting over', () => {
  const saved: Stored = {
    schemaVersion: 1,
    game: { ...EMPTY_GAME, sport: 'soccer', team: 'Westbrook Hawks', opponent: 'Lakeside Pioneers', date: '2026-12-12', platform: 'x' },
    updatedAt: '2026-12-12T20:15:00.000Z',
  }

  it('welcomes a returning user with their restored game', async () => {
    await kvSet(SESSION_KEY, saved)
    renderApp('/')
    expect(await screen.findByText(/welcome back\. resume your last session\?/i)).toBeInTheDocument()
    expect(screen.getAllByText('Westbrook Hawks').length).toBeGreaterThan(0)
    expect(screen.getByText('Setup complete')).toBeInTheDocument()
  })

  it('"Start new game" asks first, and Cancel keeps everything', async () => {
    const user = userEvent.setup()
    await kvSet(SESSION_KEY, saved)
    renderApp('/')
    await screen.findByText(/welcome back/i)
    await user.click(screen.getAllByRole('button', { name: /start new game/i })[0])
    const dialog = screen.getByRole('dialog', { name: /start a new game\?/i })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect((await kvGet<Stored>(SESSION_KEY))?.game.team).toBe('Westbrook Hawks')
  })

  it('"Start new game" clears the saved game after confirming', async () => {
    const user = userEvent.setup()
    await kvSet(SESSION_KEY, saved)
    renderApp('/')
    await screen.findByText(/welcome back/i)
    await user.click(screen.getAllByRole('button', { name: /start new game/i })[0])
    await user.click(screen.getByRole('button', { name: /clear and start new/i }))
    expect(await screen.findByRole('heading', { name: /set up today’s game/i })).toBeInTheDocument()
    expect(await kvGet(SESSION_KEY)).toBeUndefined()
  })

  it('ignores corrupted saved data instead of crashing', async () => {
    await kvSet(SESSION_KEY, { schemaVersion: 1, game: { team: 42, platform: 'myspace' }, updatedAt: 'x' })
    renderApp('/setup')
    const team = await setupPageReady()
    expect(team).toHaveValue('')
  })
})

describe('Closing safety net (backup copy)', () => {
  const record = (team: string, updatedAt: string): Stored => ({
    schemaVersion: 1,
    game: { ...EMPTY_GAME, team },
    updatedAt,
  })

  it('writes a backup synchronously the moment the page closes', async () => {
    const user = userEvent.setup()
    renderApp('/setup')
    const team = await setupPageReady()
    await user.type(team, 'Hawks')
    window.dispatchEvent(new Event('pagehide'))
    // No waiting at all: the backup must already be there.
    const backup = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') as Stored | null
    expect(backup?.game.team).toBe('Hawks')
    // ...and it's removed once the IndexedDB save completes.
    await waitFor(() => expect(localStorage.getItem(BACKUP_KEY)).toBeNull())
    expect((await kvGet<Stored>(SESSION_KEY))?.game.team).toBe('Hawks')
  })

  it('restores from a backup that is newer than IndexedDB, then moves it over', async () => {
    await kvSet(SESSION_KEY, record('Old Name', '2026-12-12T10:00:00.000Z'))
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record('Newest Name', '2026-12-12T10:00:05.000Z')))
    renderApp('/setup')
    const team = await setupPageReady()
    expect(team).toHaveValue('Newest Name')
    await waitFor(async () => expect((await kvGet<Stored>(SESSION_KEY))?.game.team).toBe('Newest Name'))
    await waitFor(() => expect(localStorage.getItem(BACKUP_KEY)).toBeNull())
  })

  it('ignores and removes a backup that is older than IndexedDB', async () => {
    await kvSet(SESSION_KEY, record('Current Name', '2026-12-12T10:00:05.000Z'))
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record('Stale Name', '2026-12-12T10:00:00.000Z')))
    renderApp('/setup')
    const team = await setupPageReady()
    expect(team).toHaveValue('Current Name')
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull()
  })

  it('"Start new game" also removes any backup', async () => {
    const user = userEvent.setup()
    await kvSet(SESSION_KEY, record('Hawks', '2026-12-12T10:00:00.000Z'))
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record('Hawks', '2026-12-12T10:00:00.000Z')))
    renderApp('/')
    await screen.findByText(/welcome back/i)
    await user.click(screen.getAllByRole('button', { name: /start new game/i })[0])
    await user.click(screen.getByRole('button', { name: /clear and start new/i }))
    await screen.findByRole('heading', { name: /set up today’s game/i })
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull()
    expect(await kvGet(SESSION_KEY)).toBeUndefined()
  })
})

describe('Routing', () => {
  it('shows a friendly page for routes that are not built yet', async () => {
    renderApp('/workspace')
    expect(await screen.findByRole('heading', { name: /this page isn’t available/i })).toBeInTheDocument()
  })
})
