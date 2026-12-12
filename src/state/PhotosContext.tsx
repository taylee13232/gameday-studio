// Uploaded photos for the current game, stored only on this device.
//
// Storage layout (IndexedDB key-value store):
//   photos:index              list of PhotoMeta for every saved photo, in upload order
//   photo:<id>:original       the original file, unchanged (never leaves the device)
//   photo:<id>:analysis       ~1200 px JPEG without metadata (sent to the AI in Stage 4)
//   photo:<id>:preview        ~640 px JPEG for the grid
// A photo's three images and its index entry are saved in one transaction.
//
// Adding photos never sends them anywhere.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { kvGet, kvGetMany, kvWrite, storageUsageBytes } from '../lib/storage/db.ts'
import { processImage } from '../lib/photos/process.ts'
import { MAX_PHOTOS, fileFingerprint, rejectReason } from '../lib/photos/rules.ts'
import { PHOTO_INDEX_KEY, photoKey } from '../lib/photos/storageKeys.ts'

const CONCURRENCY = 2

export interface PhotoMeta {
  id: string
  name: string
  type: string
  size: number
  lastModified: number
  addedAt: string
  /** Upload order; the grid is sorted by this. */
  order: number
  width: number
  height: number
  analysisWidth: number
  analysisHeight: number
  analysisBytes: number
}

export type PhotoItem =
  | { id: string; status: 'processing'; name: string; size: number; order: number }
  | { id: string; status: 'error'; name: string; size: number; order: number; error: string }
  | { id: string; status: 'ready'; name: string; size: number; order: number; meta: PhotoMeta; previewUrl: string }

export interface Rejected {
  name: string
  reason: string
}

interface PhotosValue {
  loaded: boolean
  items: PhotoItem[]
  readyCount: number
  progress: { done: number; total: number } | null
  rejected: Rejected[]
  loadError: string | null
  usageBytes: number | null
  addFiles: (files: File[]) => void
  removePhoto: (id: string) => Promise<void>
  clearAll: () => Promise<void>
  dismissRejected: () => void
  getOriginal: (id: string) => Promise<Blob | undefined>
}

const PhotosContext = createContext<PhotosValue | null>(null)

function storageErrorMessage(err: unknown): string {
  if (err instanceof DOMException && err.name === 'QuotaExceededError')
    return 'Not enough storage space on this device to save this photo.'
  return err instanceof Error ? err.message : 'Couldn’t process this photo.'
}

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export function PhotosProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PhotoItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [rejected, setRejected] = useState<Rejected[]>([])
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null)
  const [usageBytes, setUsageBytes] = useState<number | null>(null)

  /** Saved photos, kept in sync with what's in storage. */
  const savedRef = useRef<PhotoMeta[]>([])
  const itemsRef = useRef<PhotoItem[]>([])
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve())
  const generation = useRef(0) // bumped by clearAll so in-flight work is discarded
  const cancelled = useRef(new Set<string>())
  const orderCounter = useRef(0)
  const pending = useRef<{ id: string; file: File; gen: number }[]>([])
  const running = useRef(0)
  const pumpRef = useRef<() => void>(() => undefined)

  const commit = useCallback((next: PhotoItem[]) => {
    itemsRef.current = next
    setItems(next)
  }, [])
  const patchItem = useCallback(
    (id: string, item: PhotoItem | null) => {
      const next = item ? itemsRef.current.map((i) => (i.id === id ? item : i)) : itemsRef.current.filter((i) => i.id !== id)
      commit(next)
    },
    [commit],
  )
  const refreshUsage = useCallback(() => {
    void storageUsageBytes().then(setUsageBytes)
  }, [])

  /** Runs storage writes one after another, in order. */
  const enqueueWrite = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const next = writeQueue.current.then(fn, fn)
    writeQueue.current = next.catch(() => undefined)
    return next
  }, [])

  // Load saved photos on startup.
  useEffect(() => {
    let stop = false
    const urls: string[] = []
    ;(async () => {
      try {
        const index = ((await kvGet<PhotoMeta[]>(PHOTO_INDEX_KEY)) ?? []).filter((m) => m && typeof m.id === 'string')
        const previews = await kvGetMany<Blob>(index.map((m) => photoKey(m.id, 'preview')))
        if (stop) return
        const restored: PhotoItem[] = []
        const kept: PhotoMeta[] = []
        index.forEach((meta, i) => {
          const blob = previews[i]
          if (!(blob instanceof Blob)) return // skip anything incomplete
          const previewUrl = URL.createObjectURL(blob)
          urls.push(previewUrl)
          kept.push(meta)
          restored.push({ id: meta.id, status: 'ready', name: meta.name, size: meta.size, order: meta.order, meta, previewUrl })
        })
        savedRef.current = kept
        orderCounter.current = kept.reduce((max, m) => Math.max(max, m.order + 1), 0)
        commit(restored)
      } catch (err) {
        if (!stop) setLoadError(storageErrorMessage(err))
      } finally {
        if (!stop) {
          setLoaded(true)
          refreshUsage()
        }
      }
    })()
    return () => {
      stop = true
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [commit, refreshUsage])

  // Free preview URLs when the app closes.
  useEffect(
    () => () => {
      itemsRef.current.forEach((i) => i.status === 'ready' && URL.revokeObjectURL(i.previewUrl))
    },
    [],
  )

  const finishOne = useCallback(() => {
    setBatch((b) => {
      if (!b) return b
      const done = b.done + 1
      return done >= b.total ? null : { ...b, done }
    })
  }, [])

  const processOne = useCallback(
    async (job: { id: string; file: File; gen: number }) => {
      const { id, file, gen } = job
      const stale = () => gen !== generation.current || cancelled.current.has(id)
      try {
        const processed = await processImage(file)
        if (stale()) return
        const current = itemsRef.current.find((i) => i.id === id)
        if (!current) return
        const meta: PhotoMeta = {
          id,
          name: file.name,
          type: file.type,
          size: file.size,
          lastModified: file.lastModified,
          addedAt: new Date().toISOString(),
          order: current.order,
          width: processed.width,
          height: processed.height,
          analysisWidth: processed.analysisWidth,
          analysisHeight: processed.analysisHeight,
          analysisBytes: processed.analysis.size,
        }
        await enqueueWrite(async () => {
          if (stale()) return
          const nextIndex = [...savedRef.current, meta].sort((a, b) => a.order - b.order)
          await kvWrite({
            set: [
              [photoKey(id, 'original'), file],
              [photoKey(id, 'analysis'), processed.analysis],
              [photoKey(id, 'preview'), processed.preview],
              [PHOTO_INDEX_KEY, nextIndex],
            ],
          })
          savedRef.current = nextIndex
        })
        if (stale()) return
        const previewUrl = URL.createObjectURL(processed.preview)
        patchItem(id, { id, status: 'ready', name: file.name, size: file.size, order: meta.order, meta, previewUrl })
      } catch (err) {
        if (stale()) return
        patchItem(id, { id, status: 'error', name: file.name, size: file.size, order: itemsRef.current.find((i) => i.id === id)?.order ?? 0, error: storageErrorMessage(err) })
      } finally {
        if (gen === generation.current) finishOne()
      }
    },
    [enqueueWrite, finishOne, patchItem],
  )

  const pump = useCallback(() => {
    while (running.current < CONCURRENCY && pending.current.length > 0) {
      const job = pending.current.shift()!
      running.current += 1
      void processOne(job).finally(() => {
        running.current -= 1
        if (pending.current.length === 0 && running.current === 0) refreshUsage()
        pumpRef.current()
      })
    }
  }, [processOne, refreshUsage])
  useEffect(() => {
    pumpRef.current = pump
  }, [pump])

  const addFiles = useCallback(
    (files: File[]) => {
      const seen = new Set<string>()
      for (const i of itemsRef.current) {
        if (i.status === 'ready') seen.add(fileFingerprint(i.meta))
      }
      for (const job of pending.current) seen.add(fileFingerprint(job.file))
      const activeCount = itemsRef.current.filter((i) => i.status !== 'error').length

      const accepted: { id: string; file: File }[] = []
      const newlyRejected: Rejected[] = []
      for (const file of files) {
        const reason = rejectReason(file)
        if (reason) {
          newlyRejected.push({ name: file.name, reason })
          continue
        }
        const fp = fileFingerprint(file)
        if (seen.has(fp)) {
          newlyRejected.push({ name: file.name, reason: 'Already added.' })
          continue
        }
        if (activeCount + accepted.length >= MAX_PHOTOS) {
          newlyRejected.push({ name: file.name, reason: `The limit is ${MAX_PHOTOS} photos per game.` })
          continue
        }
        seen.add(fp)
        accepted.push({ id: makeId(), file })
      }

      setRejected(newlyRejected)
      if (accepted.length === 0) return

      const gen = generation.current
      const placeholders: PhotoItem[] = accepted.map(({ id, file }) => ({
        id,
        status: 'processing',
        name: file.name,
        size: file.size,
        order: orderCounter.current++,
      }))
      commit([...itemsRef.current, ...placeholders])
      setBatch((b) => (b ? { done: b.done, total: b.total + accepted.length } : { done: 0, total: accepted.length }))
      pending.current.push(...accepted.map((a) => ({ ...a, gen })))
      pump()
    },
    [commit, pump],
  )

  const removePhoto = useCallback(
    async (id: string) => {
      const item = itemsRef.current.find((i) => i.id === id)
      if (!item) return
      if (item.status !== 'ready') {
        // Not saved yet: just drop it (and discard its result if still processing).
        cancelled.current.add(id)
        pending.current = pending.current.filter((j) => j.id !== id)
        patchItem(id, null)
        return
      }
      await enqueueWrite(async () => {
        const nextIndex = savedRef.current.filter((m) => m.id !== id)
        await kvWrite({
          set: [[PHOTO_INDEX_KEY, nextIndex]],
          del: [photoKey(id, 'original'), photoKey(id, 'analysis'), photoKey(id, 'preview')],
        })
        savedRef.current = nextIndex
      })
      URL.revokeObjectURL(item.previewUrl)
      patchItem(id, null)
      refreshUsage()
    },
    [enqueueWrite, patchItem, refreshUsage],
  )

  const clearAll = useCallback(async () => {
    generation.current += 1
    pending.current = []
    cancelled.current.clear()
    setBatch(null)
    await enqueueWrite(async () => {
      await kvWrite({ del: [PHOTO_INDEX_KEY], deletePrefixes: ['photo:'] })
      savedRef.current = []
    })
    itemsRef.current.forEach((i) => i.status === 'ready' && URL.revokeObjectURL(i.previewUrl))
    orderCounter.current = 0
    commit([])
    setRejected([])
    refreshUsage()
  }, [commit, enqueueWrite, refreshUsage])

  const dismissRejected = useCallback(() => setRejected([]), [])
  const getOriginal = useCallback((id: string) => kvGet<Blob>(photoKey(id, 'original')), [])

  const sorted = useMemo(() => [...items].sort((a, b) => a.order - b.order), [items])
  const readyCount = useMemo(() => items.filter((i) => i.status === 'ready').length, [items])

  const value = useMemo<PhotosValue>(
    () => ({
      loaded,
      items: sorted,
      readyCount,
      progress: batch,
      rejected,
      loadError,
      usageBytes,
      addFiles,
      removePhoto,
      clearAll,
      dismissRejected,
      getOriginal,
    }),
    [loaded, sorted, readyCount, batch, rejected, loadError, usageBytes, addFiles, removePhoto, clearAll, dismissRejected, getOriginal],
  )

  return <PhotosContext.Provider value={value}>{children}</PhotosContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function usePhotos(): PhotosValue {
  const value = useContext(PhotosContext)
  if (!value) throw new Error('usePhotos must be used inside <PhotosProvider>')
  return value
}
