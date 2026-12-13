// AI status, consent and cost history for this device.
// - status: from /api/health (demo vs live). The key itself never reaches the browser.
// - consent: whether the user agreed to send resized photos to Anthropic.
// - usage: what each AI request actually cost, from the token counts Anthropic reported.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ANALYSIS_BATCH_SIZE, DEFAULT_ANALYSIS_MODEL, isModelId } from '../../shared/pricing.ts'
import type { ModelId } from '../../shared/pricing.ts'
import type { HealthResponse } from '../../shared/types.ts'
import { kvDelete, kvGet, kvSet } from '../lib/storage/db.ts'

export type AiStatus = 'checking' | 'demo' | 'live' | 'offline'

/** Bump when the consent notice changes in a way that needs agreeing to again. */
// v2: also covers sending game details and photo descriptions (text) when writing captions with AI.
export const CONSENT_VERSION = 2
const CONSENT_KEY = 'ai:consent:v1'
const USAGE_KEY = 'ai:usage:v1'
/** The shared access code that unlocks paid AI on this device. */
export const ACCESS_KEY = 'ai:access:v1'
const ACCESS_HEADER = 'x-access-code'

export type UnlockResult = 'ok' | 'wrong' | 'limited' | 'unavailable' | 'offline'
const MAX_USAGE_ENTRIES = 1000

export interface Consent {
  version: number
  acceptedAt: string
}

export interface UsageEntry {
  at: string
  /** Requests from one "Organize" click share a run id. */
  runId: string
  model: string
  photos: number
  /** What the request was for. Older entries have none: photo analysis. */
  kind?: 'analysis' | 'captions'
  inputTokens: number
  outputTokens: number
  costUsd: number
}

interface AiValue {
  status: AiStatus
  /** The server has paid AI behind an access code (whether or not this device has it). */
  aiAvailable: boolean
  /** This device has a saved access code. */
  hasAccessCode: boolean
  unlock: (code: string) => Promise<UnlockResult>
  /** Forgets the saved code: this device goes back to demo mode. */
  lock: () => Promise<void>
  /** Headers for /api requests (the access code, when saved). */
  apiHeaders: () => Record<string, string>
  model: ModelId
  batchSize: number
  refreshStatus: () => Promise<AiStatus>
  consent: Consent | null
  giveConsent: () => void
  withdrawConsent: () => void
  usage: UsageEntry[]
  recordUsage: (entry: UsageEntry) => void
  resetUsage: () => void
}

const AiContext = createContext<AiValue | null>(null)

interface Health {
  status: AiStatus
  aiAvailable?: boolean
  model?: ModelId
  batchSize?: number
  /** The server refused the access code (wrong, or changed). */
  denied?: boolean
  limited?: boolean
}

async function loadHealth(code: string | null): Promise<Health> {
  try {
    const res = await fetch('/api/health', { headers: code ? { [ACCESS_HEADER]: code } : undefined })
    if (res.status === 401) return { status: 'demo', aiAvailable: true, denied: true }
    if (res.status === 429) return { status: 'demo', limited: true }
    if (!res.ok) throw new Error(String(res.status))
    const body = (await res.json()) as HealthResponse
    return {
      status: body.aiMode === 'live' ? 'live' : 'demo',
      aiAvailable: body.aiAvailable === true,
      model: isModelId(body.analysisModel) ? body.analysisModel : undefined,
      batchSize:
        Number.isInteger(body.analysisBatchSize) && body.analysisBatchSize > 0 ? Math.min(body.analysisBatchSize, ANALYSIS_BATCH_SIZE) : undefined,
    }
  } catch {
    return { status: 'offline' }
  }
}

export function AiProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AiStatus>('checking')
  const [model, setModel] = useState<ModelId>(DEFAULT_ANALYSIS_MODEL)
  const [batchSize, setBatchSize] = useState(ANALYSIS_BATCH_SIZE)
  const [aiAvailable, setAiAvailable] = useState(false)
  const [hasAccessCode, setHasAccessCode] = useState(false)
  const codeRef = useRef<string | null>(null)
  const codeLoaded = useRef<Promise<void> | null>(null)
  const [consent, setConsent] = useState<Consent | null>(null)
  const [usage, setUsage] = useState<UsageEntry[]>([])
  const usageRef = useRef<UsageEntry[]>([])
  const usageLoaded = useRef(false)
  const pendingUsage = useRef<UsageEntry[]>([])

  const applyHealth = useCallback((h: Health) => {
    setStatus(h.status)
    if (h.aiAvailable !== undefined) setAiAvailable(h.aiAvailable)
    if (h.model) setModel(h.model)
    if (h.batchSize) setBatchSize(h.batchSize)
  }, [])

  const setCode = useCallback((code: string | null) => {
    codeRef.current = code
    setHasAccessCode(!!code)
  }, [])

  const loadCode = useCallback(() => {
    codeLoaded.current ??= kvGet<string>(ACCESS_KEY)
      .then((c) => setCode(typeof c === 'string' && c ? c : null))
      .catch(() => undefined)
    return codeLoaded.current
  }, [setCode])

  /** Health with the saved code; a refused code is forgotten and the check repeated without it. */
  const checkHealth = useCallback(async (): Promise<Health> => {
    await loadCode()
    let h = await loadHealth(codeRef.current)
    if (h.denied) {
      setCode(null)
      await kvDelete(ACCESS_KEY).catch(() => undefined)
      h = await loadHealth(null)
    }
    return h
  }, [loadCode, setCode])

  const refreshStatus = useCallback(async (): Promise<AiStatus> => {
    const h = await checkHealth()
    applyHealth(h)
    return h.status
  }, [applyHealth, checkHealth])

  const unlock = useCallback(
    async (code: string): Promise<UnlockResult> => {
      const c = code.trim()
      if (!c) return 'wrong'
      const h = await loadHealth(c)
      if (h.denied) return 'wrong'
      if (h.limited) return 'limited'
      if (h.status === 'offline') return 'offline'
      if (h.status !== 'live') {
        applyHealth(h)
        return 'unavailable'
      }
      setCode(c)
      await kvSet(ACCESS_KEY, c).catch(() => undefined)
      applyHealth(h)
      return 'ok'
    },
    [applyHealth, setCode],
  )

  const lock = useCallback(async () => {
    setCode(null)
    await kvDelete(ACCESS_KEY).catch(() => undefined)
    applyHealth(await loadHealth(null))
  }, [applyHealth, setCode])

  const apiHeaders = useCallback((): Record<string, string> => (codeRef.current ? { [ACCESS_HEADER]: codeRef.current } : {}), [])

  useEffect(() => {
    let stop = false
    void checkHealth().then((h) => {
      if (!stop) applyHealth(h)
    })
    kvGet<Consent>(CONSENT_KEY)
      .then((c) => {
        if (!stop && c && c.version === CONSENT_VERSION) setConsent(c)
      })
      .catch(() => undefined)
    kvGet<UsageEntry[]>(USAGE_KEY)
      .then((u) => {
        if (stop) return
        const stored = Array.isArray(u) ? u : []
        // Keep anything recorded while loading.
        const merged = [...stored, ...pendingUsage.current].slice(-MAX_USAGE_ENTRIES)
        usageLoaded.current = true
        pendingUsage.current = []
        usageRef.current = merged
        setUsage(merged)
        if (merged.length !== stored.length) void kvSet(USAGE_KEY, merged)
      })
      .catch(() => {
        usageLoaded.current = true
      })
    return () => {
      stop = true
    }
  }, [applyHealth, checkHealth])

  const giveConsent = useCallback(() => {
    const c: Consent = { version: CONSENT_VERSION, acceptedAt: new Date().toISOString() }
    setConsent(c)
    void kvSet(CONSENT_KEY, c)
  }, [])

  const withdrawConsent = useCallback(() => {
    setConsent(null)
    void kvDelete(CONSENT_KEY)
  }, [])

  const recordUsage = useCallback((entry: UsageEntry) => {
    if (!usageLoaded.current) {
      pendingUsage.current.push(entry)
      return
    }
    const next = [...usageRef.current, entry].slice(-MAX_USAGE_ENTRIES)
    usageRef.current = next
    setUsage(next)
    void kvSet(USAGE_KEY, next)
  }, [])

  const resetUsage = useCallback(() => {
    usageRef.current = []
    setUsage([])
    void kvDelete(USAGE_KEY)
  }, [])

  const value = useMemo<AiValue>(
    () => ({
      status,
      aiAvailable,
      hasAccessCode,
      unlock,
      lock,
      apiHeaders,
      model,
      batchSize,
      refreshStatus,
      consent,
      giveConsent,
      withdrawConsent,
      usage,
      recordUsage,
      resetUsage,
    }),
    [status, aiAvailable, hasAccessCode, unlock, lock, apiHeaders, model, batchSize, refreshStatus, consent, giveConsent, withdrawConsent, usage, recordUsage, resetUsage],
  )
  return <AiContext.Provider value={value}>{children}</AiContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useAi(): AiValue {
  const value = useContext(AiContext)
  if (!value) throw new Error('useAi must be used inside <AiProvider>')
  return value
}

/** Totals for display. */
// eslint-disable-next-line react/only-export-components -- small pure helper used with the hook
export function summarizeUsage(usage: UsageEntry[]) {
  const total = usage.reduce(
    (t, u) => ({ costUsd: t.costUsd + u.costUsd, photos: t.photos + u.photos, inputTokens: t.inputTokens + u.inputTokens, outputTokens: t.outputTokens + u.outputTokens }),
    { costUsd: 0, photos: 0, inputTokens: 0, outputTokens: 0 },
  )
  const lastRunId = usage.at(-1)?.runId
  const lastRun = lastRunId ? usage.filter((u) => u.runId === lastRunId) : []
  return {
    total,
    runs: new Set(usage.map((u) => u.runId)).size,
    lastRun: lastRun.length
      ? {
          at: lastRun.at(-1)!.at,
          model: lastRun[0].model,
          kind: lastRun[0].kind ?? 'analysis',
          photos: lastRun.reduce((n, u) => n + u.photos, 0),
          inputTokens: lastRun.reduce((n, u) => n + u.inputTokens, 0),
          outputTokens: lastRun.reduce((n, u) => n + u.outputTokens, 0),
          costUsd: lastRun.reduce((n, u) => n + u.costUsd, 0),
        }
      : null,
  }
}
