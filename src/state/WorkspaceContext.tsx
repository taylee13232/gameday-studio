// Final workspace: one post per photo group, built from the group's photos and
// its picked caption. Saved on this device under `workspace:v1`.
//
// Only the user's changes are stored (post order, photo order, removed photos,
// "posted" marks), so photos added or moved later still show up.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CATEGORY_IDS } from '../../shared/analysis.ts'
import type { CategoryId } from '../../shared/analysis.ts'
import { kvDelete, kvGet, kvSet } from '../lib/storage/db.ts'
import { useCaptions } from './CaptionsContext.tsx'

export const WORKSPACE_KEY = 'workspace:v1'

interface StoredPost {
  /** Unset means "included if it has a caption". */
  included?: boolean
  /** Preferred photo order (may name photos no longer in the group). */
  photoOrder: string[]
  /** Photos the user took out of this post. */
  removed: string[]
  posted: boolean
}

interface StoredWorkspace {
  schemaVersion: 1
  order: CategoryId[]
  posts: Partial<Record<CategoryId, StoredPost>>
  lastExportAt?: string
}

export interface Post {
  id: CategoryId
  label: string
  /** Photos in the post, in order; the first is the cover. */
  photoIds: string[]
  /** Group photos the user took out. */
  removedIds: string[]
  /** The picked caption (may be empty while the user is editing it). */
  caption: { optionId: string; text: string } | null
  included: boolean
  posted: boolean
}

interface WorkspaceValue {
  loaded: boolean
  posts: Post[]
  lastExportAt: string | null
  setIncluded: (id: CategoryId, included: boolean) => void
  setPosted: (id: CategoryId, posted: boolean) => void
  movePost: (id: CategoryId, delta: -1 | 1) => void
  movePhoto: (id: CategoryId, photoId: string, delta: -1 | 1) => void
  makeCover: (id: CategoryId, photoId: string) => void
  removePhoto: (id: CategoryId, photoId: string) => void
  restorePhoto: (id: CategoryId, photoId: string) => void
  recordExport: () => void
  clearWorkspace: () => Promise<void>
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null)
const EMPTY: StoredWorkspace = { schemaVersion: 1, order: [], posts: {} }
const blankPost = (): StoredPost => ({ photoOrder: [], removed: [], posted: false })
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

function sanitize(raw: unknown): StoredWorkspace | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as StoredWorkspace
  if (r.schemaVersion !== 1) return null
  const posts: StoredWorkspace['posts'] = {}
  for (const id of CATEGORY_IDS) {
    const p = r.posts?.[id]
    if (p && typeof p === 'object') {
      posts[id] = {
        included: typeof p.included === 'boolean' ? p.included : undefined,
        photoOrder: strings(p.photoOrder),
        removed: strings(p.removed),
        posted: p.posted === true,
      }
    }
  }
  return {
    schemaVersion: 1,
    order: strings(r.order).filter((id): id is CategoryId => (CATEGORY_IDS as string[]).includes(id)),
    posts,
    lastExportAt: typeof r.lastExportAt === 'string' ? r.lastExportAt : undefined,
  }
}

/** Group photos ordered by the user's preference; unknown ones keep group order at the end. */
function orderPhotos(groupIds: string[], preferred: string[]): string[] {
  const inGroup = new Set(groupIds)
  const first = preferred.filter((id) => inGroup.has(id))
  const seen = new Set(first)
  return [...first, ...groupIds.filter((id) => !seen.has(id))]
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { photoGroups, groups: captionGroups, loaded: captionsLoaded } = useCaptions()
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<StoredWorkspace>(EMPTY)
  const stateRef = useRef(state)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())

  const commit = useCallback((next: StoredWorkspace) => {
    stateRef.current = next
    setState(next)
    saveQueue.current = saveQueue.current.then(() => kvSet(WORKSPACE_KEY, next)).catch(() => undefined)
  }, [])

  useEffect(() => {
    let stop = false
    kvGet(WORKSPACE_KEY)
      .then((raw) => {
        const clean = sanitize(raw)
        if (!stop && clean) {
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

  const posts = useMemo<Post[]>(() => {
    const byId = new Map(photoGroups.map((g) => [g.id, g]))
    const ids = [...state.order.filter((id) => byId.has(id)), ...photoGroups.map((g) => g.id).filter((id) => !state.order.includes(id))]
    return ids.map((id) => {
      const g = byId.get(id)!
      const stored = state.posts[id] ?? blankPost()
      const removed = new Set(stored.removed)
      const ordered = orderPhotos(g.photoIds, stored.photoOrder)
      const cap = captionGroups[id]
      const picked = cap?.options.find((o) => o.id === cap.selectedId)
      const caption = picked ? { optionId: picked.id, text: picked.text } : null
      return {
        id,
        label: g.label,
        photoIds: ordered.filter((p) => !removed.has(p)),
        removedIds: ordered.filter((p) => removed.has(p)),
        caption,
        included: stored.included ?? caption !== null,
        posted: stored.posted,
      }
    })
  }, [photoGroups, captionGroups, state])

  /** Applies a change to one post, starting from what's on screen. */
  const update = useCallback(
    (id: CategoryId, fn: (p: StoredPost, current: Post) => StoredPost, orderOverride?: CategoryId[]) => {
      const current = posts.find((p) => p.id === id)
      if (!current) return
      const s = stateRef.current
      const stored = s.posts[id] ?? blankPost()
      commit({ ...s, order: orderOverride ?? s.order, posts: { ...s.posts, [id]: fn(stored, current) } })
    },
    [posts, commit],
  )

  const setIncluded = useCallback((id: CategoryId, included: boolean) => update(id, (p) => ({ ...p, included })), [update])
  const setPosted = useCallback((id: CategoryId, posted: boolean) => update(id, (p) => ({ ...p, posted })), [update])

  const movePost = useCallback(
    (id: CategoryId, delta: -1 | 1) => {
      const order = posts.map((p) => p.id)
      const i = order.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= order.length) return
      ;[order[i], order[j]] = [order[j], order[i]]
      const s = stateRef.current
      commit({ ...s, order })
    },
    [posts, commit],
  )

  const setPhotoOrder = useCallback(
    (id: CategoryId, reorder: (ids: string[]) => string[]) =>
      update(id, (p, cur) => ({ ...p, photoOrder: [...reorder([...cur.photoIds]), ...cur.removedIds] })),
    [update],
  )

  const movePhoto = useCallback(
    (id: CategoryId, photoId: string, delta: -1 | 1) =>
      setPhotoOrder(id, (ids) => {
        const i = ids.indexOf(photoId)
        const j = i + delta
        if (i >= 0 && j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]]
        return ids
      }),
    [setPhotoOrder],
  )

  const makeCover = useCallback(
    (id: CategoryId, photoId: string) => setPhotoOrder(id, (ids) => [photoId, ...ids.filter((x) => x !== photoId)]),
    [setPhotoOrder],
  )

  const removePhoto = useCallback(
    (id: CategoryId, photoId: string) => update(id, (p) => ({ ...p, removed: [...new Set([...p.removed, photoId])] })),
    [update],
  )
  const restorePhoto = useCallback(
    (id: CategoryId, photoId: string) => update(id, (p) => ({ ...p, removed: p.removed.filter((x) => x !== photoId) })),
    [update],
  )

  const recordExport = useCallback(() => commit({ ...stateRef.current, lastExportAt: new Date().toISOString() }), [commit])

  const clearWorkspace = useCallback(async () => {
    stateRef.current = EMPTY
    setState(EMPTY)
    saveQueue.current = saveQueue.current.then(() => kvDelete(WORKSPACE_KEY)).catch(() => undefined)
    await saveQueue.current
  }, [])

  const value = useMemo<WorkspaceValue>(
    () => ({
      loaded: loaded && captionsLoaded,
      posts,
      lastExportAt: state.lastExportAt ?? null,
      setIncluded,
      setPosted,
      movePost,
      movePhoto,
      makeCover,
      removePhoto,
      restorePhoto,
      recordExport,
      clearWorkspace,
    }),
    [loaded, captionsLoaded, posts, state.lastExportAt, setIncluded, setPosted, movePost, movePhoto, makeCover, removePhoto, restorePhoto, recordExport, clearWorkspace],
  )
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

/** Included, with a non-empty caption and at least one photo. */
// eslint-disable-next-line react/only-export-components -- small pure helper used with the hook
export function isReady(p: Post): boolean {
  return p.included && p.caption !== null && p.caption.text.trim() !== '' && p.photoIds.length > 0
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace must be used inside <WorkspaceProvider>')
  return value
}
