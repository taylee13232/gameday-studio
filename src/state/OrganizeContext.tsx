// Photo organization: analysis results, user moves, and the resulting groups.
// Saved on this device under `organize:v1`.
//
// Demo mode sends the server only photo ids and sizes, never image data.
// Live (AI) mode sends the resized copies made at upload (at most 1200 px, no
// location data), in small batches, and only after the user has agreed.
// On-device mode runs a small AI model in this browser: photos aren't sent anywhere.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ANALYZE_META_FIELD, CATEGORY_IDS, analyzeImageField } from '../../shared/analysis.ts'
import type { AnalyzeErrorCode, AnalyzeRequest, AnalyzeResponse, PhotoAnalysis } from '../../shared/analysis.ts'
import { categoryStrategy } from '../lib/grouping/strategy.ts'
import type { GroupablePhoto, PhotoGroup } from '../lib/grouping/strategy.ts'
import { photoKey } from '../lib/photos/storageKeys.ts'
import { kvDelete, kvGet, kvGetMany, kvSet } from '../lib/storage/db.ts'
import { classifyOnDevice, loadDeviceModel, stopDevice } from '../lib/device/deviceClassifier.ts'
import { toDeviceAnalysis } from '../lib/device/classify.ts'
import { useAi } from './AiContext.tsx'
import { usePhotos } from './PhotosContext.tsx'
import type { PhotoMeta } from './PhotosContext.tsx'

const ORGANIZE_KEY = 'organize:v1'
const DEMO_CHUNK = 50
const LIVE_CONCURRENCY = 2
/** On-device results are saved after every few photos. */
const DEVICE_CHUNK = 5

interface StoredOrganize {
  schemaVersion: 1
  /** Mode of the most recent run. Each analysis also records its own source. */
  mode: 'demo' | 'live' | 'device'
  analyses: Record<string, PhotoAnalysis>
  /** photoId -> groupId, for photos the user moved by hand. */
  overrides: Record<string, string>
  analyzedAt: string
}

export type AnalyzeScope = 'new' | 'all'

/** server: demo or Claude, depending on the server. device: on-device AI in this browser. */
export type Engine = 'server' | 'device'

export interface AnalyzeProgress {
  done: number
  total: number
  engine: Engine
  /** On-device only: model download, before analysis starts. */
  download?: { loadedBytes: number; totalBytes: number }
}

interface OrganizeValue {
  loaded: boolean
  mode: 'demo' | 'live' | 'device' | null
  groups: PhotoGroup[]
  /** Saved photos that have no analysis yet. */
  unanalyzed: PhotoMeta[]
  /** Photos whose groups are demo placeholders. */
  demoCount: number
  aiCount: number
  deviceCount: number
  analyses: Record<string, PhotoAnalysis>
  overrides: Record<string, string>
  photosById: Record<string, PhotoMeta>
  analyzing: boolean
  progress: AnalyzeProgress | null
  error: string | null
  /** Photos the last run couldn't analyze. */
  failedCount: number
  /** The last on-device run couldn't load or run the model (Demo Mode is the way out). */
  deviceFailed: boolean
  /** The photos a run would analyze, for estimates. */
  targetsFor: (scope: AnalyzeScope, engine?: Engine) => PhotoMeta[]
  analyze: (scope: AnalyzeScope, engine?: Engine) => Promise<void>
  cancelAnalyze: () => void
  movePhotos: (ids: string[], groupId: string) => void
  undoMoves: () => void
  clearOrganize: () => Promise<void>
}

const OrganizeContext = createContext<OrganizeValue | null>(null)

function isAnalysis(a: unknown): a is PhotoAnalysis {
  if (!a || typeof a !== 'object') return false
  const x = a as PhotoAnalysis
  return (
    typeof x.photoId === 'string' &&
    (CATEGORY_IDS as string[]).includes(x.category) &&
    typeof x.description === 'string' &&
    !!x.attributes &&
    (x.source === 'demo' || x.source === 'ai' || x.source === 'device')
  )
}

class RunError extends Error {
  readonly code: AnalyzeErrorCode | 'network' | 'storage'
  constructor(code: AnalyzeErrorCode | 'network' | 'storage', message: string) {
    super(message)
    this.code = code
  }
}

async function postAnalyze(body: BodyInit, signal: AbortSignal, json: boolean, extraHeaders: Record<string, string>): Promise<AnalyzeResponse> {
  let res: Response
  try {
    res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { ...(json ? { 'content-type': 'application/json' } : {}), ...extraHeaders },
      body,
      signal,
    })
  } catch (err) {
    if (signal.aborted) throw err
    throw new RunError('network', 'Couldn’t reach the server. Check your connection and try again.')
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; code?: AnalyzeErrorCode }
    throw new RunError(j.code ?? 'ai-error', j.error ?? `The server responded ${res.status}.`)
  }
  return (await res.json()) as AnalyzeResponse
}

const newRunId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()))

export function OrganizeProvider({ children }: { children: ReactNode }) {
  const { items, loaded: photosLoaded } = usePhotos()
  const { status: aiStatus, batchSize, refreshStatus, recordUsage, apiHeaders, lock } = useAi()
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<StoredOrganize | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [progress, setProgress] = useState<AnalyzeProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [failedCount, setFailedCount] = useState(0)
  const [deviceFailed, setDeviceFailed] = useState(false)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const stateRef = useRef<StoredOrganize | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const persist = useCallback((next: StoredOrganize | null) => {
    stateRef.current = next
    setState(next)
    saveQueue.current = saveQueue.current
      .then(() => (next ? kvSet(ORGANIZE_KEY, next) : kvDelete(ORGANIZE_KEY)))
      .catch((err: unknown) => setError(err instanceof Error ? `Couldn’t save groups: ${err.message}` : 'Couldn’t save groups.'))
  }, [])

  // Load once.
  useEffect(() => {
    let stop = false
    kvGet<StoredOrganize>(ORGANIZE_KEY)
      .then((stored) => {
        if (stop) return
        if (stored && stored.schemaVersion === 1 && stored.analyses && typeof stored.analyses === 'object') {
          const analyses = Object.fromEntries(Object.entries(stored.analyses).filter(([, a]) => isAnalysis(a)))
          const clean: StoredOrganize = {
            ...stored,
            analyses,
            overrides: stored.overrides && typeof stored.overrides === 'object' ? stored.overrides : {},
          }
          stateRef.current = clean
          setState(clean)
        }
      })
      .catch(() => undefined)
      .finally(() => !stop && setLoaded(true))
    return () => {
      stop = true
    }
  }, [])

  const ready = useMemo(() => items.flatMap((i) => (i.status === 'ready' ? [i.meta] : [])), [items])
  const photosById = useMemo(() => Object.fromEntries(ready.map((m) => [m.id, m])), [ready])

  // Forget analysis for photos that were removed.
  useEffect(() => {
    if (!photosLoaded || !loaded) return
    const current = stateRef.current
    if (!current) return
    const stale = Object.keys(current.analyses).filter((id) => !photosById[id])
    if (stale.length === 0) return
    const analyses = { ...current.analyses }
    const overrides = { ...current.overrides }
    for (const id of stale) {
      delete analyses[id]
      delete overrides[id]
    }
    persist(Object.keys(analyses).length ? { ...current, analyses, overrides } : null)
  }, [photosById, photosLoaded, loaded, persist])

  // Stop a run if the page unmounts.
  useEffect(() => () => abortRef.current?.abort(), [])

  const analyses = useMemo(() => state?.analyses ?? {}, [state])
  const overrides = useMemo(() => state?.overrides ?? {}, [state])

  const groups = useMemo(() => {
    const groupable: GroupablePhoto[] = ready.flatMap((m) =>
      analyses[m.id] ? [{ id: m.id, order: m.order, width: m.width, height: m.height, analysis: analyses[m.id] }] : [],
    )
    return categoryStrategy.group(groupable, overrides)
  }, [ready, analyses, overrides])

  const unanalyzed = useMemo(() => ready.filter((m) => !analyses[m.id]), [ready, analyses])
  const demoCount = useMemo(() => ready.filter((m) => analyses[m.id]?.source === 'demo').length, [ready, analyses])
  const aiCount = useMemo(() => ready.filter((m) => analyses[m.id]?.source === 'ai').length, [ready, analyses])
  const deviceCount = useMemo(() => ready.filter((m) => analyses[m.id]?.source === 'device').length, [ready, analyses])

  const targetsFor = useCallback(
    (scope: AnalyzeScope, engine: Engine = 'server'): PhotoMeta[] => {
      const current = stateRef.current?.analyses ?? analyses
      if (engine === 'device') {
        // On-device never overwrites Claude results; "new" also upgrades demo placeholders.
        return scope === 'all'
          ? ready.filter((m) => current[m.id]?.source !== 'ai')
          : ready.filter((m) => !current[m.id] || current[m.id].source === 'demo')
      }
      if (aiStatus === 'live') {
        // AI mode: "new" also upgrades demo placeholders.
        return scope === 'all' ? ready : ready.filter((m) => !current[m.id] || current[m.id].source === 'demo')
      }
      // Demo mode never overwrites AI results.
      return scope === 'all' ? ready.filter((m) => current[m.id]?.source !== 'ai') : ready.filter((m) => !current[m.id])
    },
    [aiStatus, ready, analyses],
  )

  /** Saves a batch of results right away, so finished work survives a cancel or error. */
  const mergeResults = useCallback(
    (results: PhotoAnalysis[], mode: 'demo' | 'live' | 'device') => {
      if (results.length === 0) return
      const prev = stateRef.current
      const nextAnalyses = { ...(prev?.analyses ?? {}) }
      for (const r of results) nextAnalyses[r.photoId] = r
      persist({ schemaVersion: 1, mode, analyses: nextAnalyses, overrides: prev?.overrides ?? {}, analyzedAt: new Date().toISOString() })
    },
    [persist],
  )

  const analyze = useCallback(
    async (scope: AnalyzeScope, engine: Engine = 'server') => {
      if (abortRef.current) return
      const targets = targetsFor(scope, engine)
      if (targets.length === 0) return
      const controller = new AbortController()
      abortRef.current = controller
      setAnalyzing(true)
      setError(null)
      setFailedCount(0)
      setDeviceFailed(false)
      setProgress({ done: 0, total: targets.length, engine })
      let done = 0
      let failed = 0
      const tick = (n: number) => {
        done += n
        setProgress({ done, total: targets.length, engine })
      }

      try {
        if (engine === 'device') {
          // On-device AI: photos stay in this browser. Only the model is downloaded.
          const onAbort = () => stopDevice()
          controller.signal.addEventListener('abort', onAbort)
          try {
            setProgress({ done: 0, total: targets.length, engine, download: { loadedBytes: 0, totalBytes: 0 } })
            await loadDeviceModel((d) => setProgress({ done: 0, total: targets.length, engine, download: d }))
            setProgress({ done: 0, total: targets.length, engine })
            let pending: PhotoAnalysis[] = []
            for (let i = 0; i < targets.length && !controller.signal.aborted; i += DEVICE_CHUNK) {
              const chunk = targets.slice(i, i + DEVICE_CHUNK)
              const blobs = await kvGetMany<Blob>(chunk.map((m) => photoKey(m.id, 'analysis'))).catch(() => {
                throw new RunError('storage', 'Couldn’t read photos saved on this device.')
              })
              for (let j = 0; j < chunk.length && !controller.signal.aborted; j++) {
                const blob = blobs[j]
                if (blob instanceof Blob) {
                  try {
                    pending.push(toDeviceAnalysis(chunk[j].id, await classifyOnDevice(chunk[j].id, blob)))
                  } catch {
                    if (controller.signal.aborted) break
                    failed++
                  }
                } else failed++
                tick(1)
              }
              mergeResults(pending, 'device')
              pending = []
            }
            if (controller.signal.aborted) throw new DOMException('Stopped.', 'AbortError')
          } finally {
            controller.signal.removeEventListener('abort', onAbort)
          }
        } else if (aiStatus !== 'live') {
          // Demo: ids and sizes only. No image data.
          for (let i = 0; i < targets.length; i += DEMO_CHUNK) {
            const chunk = targets.slice(i, i + DEMO_CHUNK)
            const body: AnalyzeRequest = { photos: chunk.map((m) => ({ id: m.id, width: m.width, height: m.height })) }
            const data = await postAnalyze(JSON.stringify(body), controller.signal, true, apiHeaders())
            const wanted = new Set(chunk.map((m) => m.id))
            mergeResults(data.results.filter((r) => isAnalysis(r) && wanted.has(r.photoId)), data.mode)
            tick(chunk.length)
          }
        } else {
          // AI: resized copies in batches, two requests at a time.
          const runId = newRunId()
          const batches: PhotoMeta[][] = []
          for (let i = 0; i < targets.length; i += batchSize) batches.push(targets.slice(i, i + batchSize))
          let next = 0
          let fatal: unknown = null
          const worker = async () => {
            while (!fatal && !controller.signal.aborted && next < batches.length) {
              const batch = batches[next++]
              try {
                const blobs = await kvGetMany<Blob>(batch.map((m) => photoKey(m.id, 'analysis'))).catch(() => {
                  throw new RunError('storage', 'Couldn’t read photos saved on this device.')
                })
                const sendable = batch.filter((_, i) => blobs[i] instanceof Blob)
                failed += batch.length - sendable.length
                if (sendable.length === 0) {
                  tick(batch.length)
                  continue
                }
                const form = new FormData()
                const meta: AnalyzeRequest = { photos: sendable.map((m) => ({ id: m.id, width: m.analysisWidth, height: m.analysisHeight })) }
                form.append(ANALYZE_META_FIELD, JSON.stringify(meta))
                batch.forEach((m, i) => {
                  const blob = blobs[i]
                  if (blob instanceof Blob) form.append(analyzeImageField(m.id), blob, `${m.id}.jpg`)
                })
                const data = await postAnalyze(form, controller.signal, false, apiHeaders())
                if (data.usage) {
                  recordUsage({ at: new Date().toISOString(), runId, photos: sendable.length, ...data.usage })
                }
                const wanted = new Set(sendable.map((m) => m.id))
                const good = data.results.filter((r) => isAnalysis(r) && wanted.has(r.photoId))
                mergeResults(good, data.mode)
                failed += sendable.length - good.length
                tick(batch.length)
              } catch (err) {
                if (!fatal) fatal = err
              }
            }
          }
          await Promise.all(Array.from({ length: Math.min(LIVE_CONCURRENCY, batches.length) }, worker))
          if (fatal) throw fatal
        }
        setFailedCount(failed)
        if (failed > 0) {
          setError(
            `${failed === 1 ? '1 photo' : `${failed} photos`} couldn’t be analyzed. ${failed === 1 ? 'It’s' : 'They’re'} still waiting to be organized, so you can try again.`,
          )
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setError('Stopped. Photos analyzed before you stopped are kept.')
        } else if (engine === 'device' && !(err instanceof RunError)) {
          setDeviceFailed(true)
          setError(
            `On-device AI couldn’t load or run in this browser${err instanceof Error && err.message ? ` (${err.message.slice(0, 160)})` : ''}. Photos already sorted are kept. Check your connection and try again, or use Demo Mode instead.`,
          )
        } else if (err instanceof RunError) {
          if (err.code === 'mode-mismatch') void refreshStatus()
          if (err.code === 'access-denied') {
            void lock()
            setError('The access code on this device no longer works, so AI is off. Enter the new code to use AI again. Your photos and groups are unchanged.')
          } else setError(err.message)
        } else {
          setError(err instanceof Error ? err.message : 'Something went wrong.')
        }
      } finally {
        abortRef.current = null
        setAnalyzing(false)
        setProgress(null)
      }
    },
    [targetsFor, aiStatus, batchSize, mergeResults, recordUsage, refreshStatus, apiHeaders, lock],
  )

  const cancelAnalyze = useCallback(() => abortRef.current?.abort(), [])

  const movePhotos = useCallback(
    (ids: string[], groupId: string) => {
      const current = stateRef.current
      if (!current || !categoryStrategy.groupIds.includes(groupId)) return
      const overrides = { ...current.overrides }
      for (const id of ids) {
        if (!current.analyses[id]) continue
        // Moving back to the AI's own choice clears the override.
        if (current.analyses[id].category === groupId) delete overrides[id]
        else overrides[id] = groupId
      }
      persist({ ...current, overrides })
    },
    [persist],
  )

  const undoMoves = useCallback(() => {
    const current = stateRef.current
    if (current) persist({ ...current, overrides: {} })
  }, [persist])

  const clearOrganize = useCallback(async () => {
    abortRef.current?.abort()
    persist(null)
    setError(null)
    setFailedCount(0)
    setDeviceFailed(false)
    await saveQueue.current
  }, [persist])

  const value = useMemo<OrganizeValue>(
    () => ({
      loaded: loaded && photosLoaded,
      mode: state?.mode ?? null,
      groups,
      unanalyzed,
      demoCount,
      aiCount,
      deviceCount,
      analyses,
      overrides,
      photosById,
      analyzing,
      progress,
      error,
      failedCount,
      deviceFailed,
      targetsFor,
      analyze,
      cancelAnalyze,
      movePhotos,
      undoMoves,
      clearOrganize,
    }),
    [
      loaded,
      photosLoaded,
      state,
      groups,
      unanalyzed,
      demoCount,
      aiCount,
      deviceCount,
      analyses,
      overrides,
      photosById,
      analyzing,
      progress,
      error,
      failedCount,
      deviceFailed,
      targetsFor,
      analyze,
      cancelAnalyze,
      movePhotos,
      undoMoves,
      clearOrganize,
    ],
  )
  return <OrganizeContext.Provider value={value}>{children}</OrganizeContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useOrganize(): OrganizeValue {
  const value = useContext(OrganizeContext)
  if (!value) throw new Error('useOrganize must be used inside <OrganizeProvider>')
  return value
}
