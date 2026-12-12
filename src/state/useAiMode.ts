// Reads the server's AI mode from /api/health (demo vs live). Never the key.
import { useEffect, useState } from 'react'
import type { HealthResponse } from '../../shared/types.ts'

export type AiStatus = 'checking' | 'demo' | 'live' | 'offline'

export function useAiMode(): AiStatus {
  const [status, setStatus] = useState<AiStatus>('checking')
  useEffect(() => {
    let cancelled = false
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const body = (await res.json()) as HealthResponse
        if (!cancelled) setStatus(body.aiMode === 'live' ? 'live' : 'demo')
      })
      .catch(() => {
        if (!cancelled) setStatus('offline')
      })
    return () => {
      cancelled = true
    }
  }, [])
  return status
}
