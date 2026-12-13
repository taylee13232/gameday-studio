// Access code from the app's side: the server is simulated (no real AI requests).
// The server's own checks are tested in worker/worker.test.ts.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { kvDelete, kvGet, kvSet } from '../lib/storage/db.ts'
import { ACCESS_KEY } from '../state/AiContext.tsx'

let serverCode = 'right-code-123456'
const seenCodes: (string | null)[] = []
const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const code = new Headers(init?.headers).get('x-access-code')
  seenCodes.push(code)
  if (code !== null && code !== serverCode) return new Response(JSON.stringify({ ok: false, code: 'access-denied', error: 'no' }), { status: 401 })
  if (String(input) === '/api/health') {
    return new Response(
      JSON.stringify({ ok: true, service: 'gameday-studio', aiMode: code ? 'live' : 'demo', aiAvailable: true, analysisModel: 'claude-haiku-5-5', analysisBatchSize: 10 }),
    )
  }
  return new Response('{}', { status: 404 })
})

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <App />
    </MemoryRouter>,
  )
}

const sidebar = () => screen.getAllByRole('complementary')[0]

beforeEach(async () => {
  serverCode = 'right-code-123456'
  seenCodes.length = 0
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  await kvDelete(ACCESS_KEY)
})
afterEach(async () => {
  cleanup()
  await new Promise((r) => setTimeout(r, 50))
})

describe('access code', () => {
  it('unlocks AI with the right code, rejects a wrong one, and can be forgotten', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(await within(sidebar()).findByRole('button', { name: /enter access code/i }))
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Access code')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveFocus()

    await user.type(input, 'wrong-code-000000')
    await user.click(within(dialog).getByRole('button', { name: 'Unlock AI' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('isn’t right')
    expect(await kvGet(ACCESS_KEY)).toBeUndefined()

    await user.clear(input)
    await user.type(input, 'right-code-123456{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(within(sidebar()).getByText('AI: Connected')).toBeInTheDocument()
    expect(await kvGet(ACCESS_KEY)).toBe('right-code-123456')

    await user.click(within(sidebar()).getByRole('button', { name: /forget access code/i }))
    await within(sidebar()).findByText('AI: Demo mode')
    expect(await kvGet(ACCESS_KEY)).toBeUndefined()
  })

  it('uses a saved code on startup, and forgets it if the server changed the code', async () => {
    await kvSet(ACCESS_KEY, 'right-code-123456')
    renderApp()
    await within(sidebar()).findByText('AI: Connected')
    expect(seenCodes[0]).toBe('right-code-123456')
    cleanup()

    serverCode = 'new-code-999999999'
    renderApp()
    await within(sidebar()).findByText('AI: Demo mode')
    await waitFor(async () => expect(await kvGet(ACCESS_KEY)).toBeUndefined())
    expect(within(sidebar()).getByRole('button', { name: /enter access code/i })).toBeInTheDocument()
  })
})
