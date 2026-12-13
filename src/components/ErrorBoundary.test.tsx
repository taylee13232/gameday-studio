import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary.tsx'

vi.mock('../lib/storage/db.ts', () => ({ kvGet: () => Promise.reject(new Error('blocked by the browser')) }))
// Imported after the mock so the warning sees storage fail.
const { StorageWarning } = await import('./layout/Safety.tsx')

function Boom(): never {
  throw new Error('kaboom')
}

describe('ErrorBoundary', () => {
  it('shows a recovery message instead of a blank page, and clears on navigation', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { rerender } = render(
      <ErrorBoundary resetKey="/organize">
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('saved on this device and haven’t been lost')
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument()
    // What's logged is the error type only.
    expect(quiet.mock.calls.some((c) => c[0] === 'GameDay Studio: a screen crashed' && c[1] === 'Error')).toBe(true)

    rerender(
      <ErrorBoundary resetKey="/captions">
        <p>Captions page</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('Captions page')).toBeInTheDocument()
    quiet.mockRestore()
  })
})

describe('StorageWarning', () => {
  it('warns when the browser blocks on-device storage', async () => {
    render(<StorageWarning />)
    expect(await screen.findByRole('alert')).toHaveTextContent('isn’t letting the app save your work (blocked by the browser)')
  })
})
