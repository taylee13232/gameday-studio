// Photo organization: analysis results, user moves, and the resulting groups.
// Saved on this device under `organize:v1`.
//
// Demo mode sends the server only photo ids and sizes, never image data.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { AnalyzeRequest, AnalyzeResponse, PhotoAnalysis } from '../../shared/analysis.ts'
import { CATEGORY_IDS } from '../../shared/analysis.ts'
import { categoryStrategy } from '../lib/grouping/strategy.ts'
import type { GroupablePhoto, PhotoGroup } from '../lib/grouping/strategy.ts'
import { kvDelete, kvGet, kvSet } from '../lib/storage/db.ts'
import { usePhotos } from './PhotosContext.tsx'
import type { PhotoMeta } from './PhotosContext.tsx'

const ORGANIZE_KEY = 'organize:v1'
const REQUEST_CHUNK = 50

interface StoredOrganize {
  schemaVersion: 1
  mode: 'demo' | 'live'
  analyses: Record<string, PhotoAnalysis>
  /** photoId -> groupId, for photos the user moved by hand. */
  overrides: Record<string, string>
  analyzedAt: string
}

interface OrganizeValue {
  loaded: boolean
  mode: 'demo' | 'live' | null
  groups: PhotoGroup[]
  /** Saved photos that have no analysis yet. */
  unanalyzed: PhotoMeta[]
  analyses: Record<string, PhotoAnalysis>
  overrides: Record<string, string>
  photosById: Record<string, PhotoMeta>
  analyzing: boolean
  error: string | null
  analyze: (scope: 'new' | 'all') => Promise<void>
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
    (x.source === 'demo' || x.source === 'ai')
  )
}

export function OrganizeProvider({ children }: { children: ReactNode }) {
  const { items, loaded: photosLoaded } = usePhotos()
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<StoredOrganize | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const stateRef = useRef<StoredOrganize | null>(null)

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

  const analyses = useMemo(() => state?.analyses ?? {}, [state])
  const overrides = useMemo(() => state?.overrides ?? {}, [state])

  const groups = useMemo(() => {
    const groupable: GroupablePhoto[] = ready.flatMap((m) =>
      analyses[m.id] ? [{ id: m.id, order: m.order, width: m.width, height: m.height, analysis: analyses[m.id] }] : [],
    )
    return categoryStrategy.group(groupable, overrides)
  }, [ready, analyses, overrides])

  const unanalyzed = useMemo(() => ready.filter((m) => !analyses[m.id]), [ready, analyses])

  const analyze = useCallback(
    async (scope: 'new' | 'all') => {
      const targets = scope === 'all' ? ready : ready.filter((m) => !stateRef.current?.analyses[m.id])
      if (targets.length === 0) return
      setAnalyzing(true)
      setError(null)
      try {
        const results: PhotoAnalysis[] = []
        let mode: 'demo' | 'live' = 'demo'
        for (let i = 0; i < targets.length; i += REQUEST_CHUNK) {
          const chunk = targets.slice(i, i + REQUEST_CHUNK)
          // Ids and sizes only. No image data is sent in demo mode.
          const body: AnalyzeRequest = { photos: chunk.map((m) => ({ id: m.id, width: m.width, height: m.height })) }
          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
          if (!res.ok) {
            const msg = await res
              .json()
              .then((j: { error?: string }) => j.error)
              .catch(() => undefined)
            throw new Error(msg ?? `The server responded ${res.status}.`)
          }
          const data = (await res.json()) as AnalyzeResponse
          mode = data.mode
          const wanted = new Set(chunk.map((m) => m.id))
          results.push(...data.results.filter((r) => isAnalysis(r) && wanted.has(r.photoId)))
        }
        const prev = stateRef.current
        const nextAnalyses = { ...(scope === 'all' ? {} : prev?.analyses ?? {}) }
        for (const r of results) nextAnalyses[r.photoId] = r
        persist({
          schemaVersion: 1,
          mode,
          analyses: nextAnalyses,
          overrides: prev?.overrides ?? {},
          analyzedAt: new Date().toISOString(),
        })
      } catch (err) {
        setError(err instanceof TypeError ? 'Couldn’t reach the server. Check your connection and try again.' : err instanceof Error ? err.message : 'Something went wrong.')
      } finally {
        setAnalyzing(false)
      }
    },
    [ready, persist],
  )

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
    persist(null)
    setError(null)
    await saveQueue.current
  }, [persist])

  const value = useMemo<OrganizeValue>(
    () => ({
      loaded: loaded && photosLoaded,
      mode: state?.mode ?? null,
      groups,
      unanalyzed,
      analyses,
      overrides,
      photosById,
      analyzing,
      error,
      analyze,
      movePhotos,
      undoMoves,
      clearOrganize,
    }),
    [loaded, photosLoaded, state, groups, unanalyzed, analyses, overrides, photosById, analyzing, error, analyze, movePhotos, undoMoves, clearOrganize],
  )
  return <OrganizeContext.Provider value={value}>{children}</OrganizeContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useOrganize(): OrganizeValue {
  const value = useContext(OrganizeContext)
  if (!value) throw new Error('useOrganize must be used inside <OrganizeProvider>')
  return value
}
