// Stage 0 placeholder: proves the website can reach the Worker's /api/health.
// Replaced by the real dashboard shell in Stage 1.
import { useEffect, useState } from 'react'
import type { HealthResponse } from '../shared/types.ts'

type Status =
  | { state: 'loading' }
  | { state: 'ok'; health: HealthResponse }
  | { state: 'error'; message: string }

export default function App() {
  const [status, setStatus] = useState<Status>({ state: 'loading' })

  useEffect(() => {
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) throw new Error(`Server responded ${res.status}`)
        setStatus({ state: 'ok', health: (await res.json()) as HealthResponse })
      })
      .catch((err: unknown) =>
        setStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) }),
      )
  }, [])

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 p-8">
      <div className="flex items-center gap-3">
        <span className="h-3 w-3 rounded-full bg-accent" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight">GameDay Studio</h1>
      </div>
      <p className="text-ink-400">Stage 0: project setup check.</p>

      <section className="rounded-xl border border-ink-700 bg-ink-900 p-5 text-sm">
        <h2 className="mb-3 font-medium">Server connection</h2>
        {status.state === 'loading' && <p className="text-ink-400">Checking /api/health…</p>}
        {status.state === 'error' && <p className="text-red-400">Not connected: {status.message}</p>}
        {status.state === 'ok' && (
          <ul className="space-y-1">
            <li>✅ Worker reachable</li>
            <li>
              AI mode:{' '}
              {status.health.aiMode === 'live' ? (
                <strong className="text-accent">LIVE (key configured)</strong>
              ) : (
                <strong>DEMO (no AI key configured; nothing is sent to an AI service)</strong>
              )}
            </li>
          </ul>
        )}
      </section>
    </main>
  )
}
