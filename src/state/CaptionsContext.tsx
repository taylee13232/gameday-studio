// Caption options for each photo group: written by the server (templates in demo
// mode, Claude in AI mode), edited and picked by the user, saved on this device
// under `captions:v1`.
//
// Requests carry only the game details from Game Setup and, in AI mode, the short
// text descriptions from photo analysis. Never photos, never photo ids.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CATEGORY_IDS } from '../../shared/analysis.ts'
import type { CategoryId } from '../../shared/analysis.ts'
import { MAX_OPTIONS, TONE_IDS } from '../../shared/captions.ts'
import type { CaptionFacts, CaptionsRequest, CaptionsResponse, ToneId } from '../../shared/captions.ts'
import { factsKey, toCaptionFacts } from '../lib/captions.ts'
import { useGameStatus } from '../lib/useGameStatus.ts'
import { isSetupComplete } from '../lib/gameInfo.ts'
import { kvDelete, kvGet, kvSet } from '../lib/storage/db.ts'
import { useAi } from './AiContext.tsx'
import { useOrganize } from './OrganizeContext.tsx'
import { useSession } from './SessionContext.tsx'

export const CAPTIONS_KEY = 'captions:v1'
export const CAPTION_SAVE_DELAY_MS = 400
const MAX_DESCRIPTIONS = 12

export interface CaptionOption {
  id: string
  tone: ToneId
  text: string
  /** The text as written, so edits can be undone. */
  original: string
  source: 'template' | 'ai'
}

export interface GroupCaptions {
  options: CaptionOption[]
  selectedId: string | null
  /** Photos in the group when the options were written. */
  photoIds: string[]
  /** Game details the options were written from. */
  factsKey: string
  /** Counts "new options" requests so template wording changes. */
  variant: number
  writtenAt: string
}

interface StoredCaptions {
  schemaVersion: 1
  groups: Partial<Record<CategoryId, GroupCaptions>>
}

export type CaptionSaveStatus = 'idle' | 'saving' | 'saved' | 'error'

interface CaptionsValue {
  loaded: boolean
  groups: Partial<Record<CategoryId, GroupCaptions>>
  facts: CaptionFacts
  currentFactsKey: string
  setupComplete: boolean
  /** Groups with photos, in display order. */
  photoGroups: { id: CategoryId; label: string; photoIds: string[] }[]
  writing: Partial<Record<CategoryId, boolean>>
  errors: Partial<Record<CategoryId, string>>
  saveStatus: CaptionSaveStatus
  /** Writes options for a group. With `more`, keeps the picked option and adds new ones. */
  write: (groupId: CategoryId, opts?: { more?: boolean }) => Promise<void>
  /** Writes options for every group that has photos but no options yet. */
  writeMissing: () => Promise<void>
  editOption: (groupId: CategoryId, optionId: string, text: string) => void
  resetOption: (groupId: CategoryId, optionId: string) => void
  selectOption: (groupId: CategoryId, optionId: string | null) => void
  clearCaptions: () => Promise<void>
}

const CaptionsContext = createContext<CaptionsValue | null>(null)

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

function isGroupCaptions(g: unknown): g is GroupCaptions {
  if (!g || typeof g !== 'object') return false
  const x = g as GroupCaptions
  return (
    Array.isArray(x.options) &&
    x.options.every(
      (o) =>
        o &&
        typeof o.id === 'string' &&
        typeof o.text === 'string' &&
        typeof o.original === 'string' &&
        (TONE_IDS as string[]).includes(o.tone),
    ) &&
    Array.isArray(x.photoIds) &&
    typeof x.factsKey === 'string'
  )
}

function sanitize(raw: unknown): StoredCaptions | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as StoredCaptions
  if (r.schemaVersion !== 1 || !r.groups || typeof r.groups !== 'object') return null
  const groups: StoredCaptions['groups'] = {}
  for (const id of CATEGORY_IDS) {
    const g = r.groups[id]
    if (isGroupCaptions(g)) {
      const selectedId = g.options.some((o) => o.id === g.selectedId) ? g.selectedId : null
      groups[id] = { ...g, selectedId, variant: Number.isInteger(g.variant) ? g.variant : 0 }
    }
  }
  return { schemaVersion: 1, groups }
}

class AccessDenied extends Error {}

async function postCaptions(body: CaptionsRequest, extraHeaders: Record<string, string>): Promise<CaptionsResponse> {
  let res: Response
  try {
    res = await fetch('/api/captions', { method: 'POST', headers: { 'content-type': 'application/json', ...extraHeaders }, body: JSON.stringify(body) })
  } catch {
    throw new Error('Couldn’t reach the server. Check your connection and try again.')
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
    if (j.code === 'access-denied')
      throw new AccessDenied('The access code on this device no longer works, so AI is off. Enter the new code, or try again to use the templates.')
    throw new Error(j.error ?? `The server responded ${res.status}.`)
  }
  const data = (await res.json()) as CaptionsResponse
  if (!Array.isArray(data.captions)) throw new Error('The server sent an unexpected response.')
  return data
}

export function CaptionsProvider({ children }: { children: ReactNode }) {
  const { game } = useSession()
  const { groups: photoGroupsAll, analyses, loaded: organizeLoaded } = useOrganize()
  const { status: aiStatus, recordUsage, apiHeaders, lock } = useAi()
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<StoredCaptions>({ schemaVersion: 1, groups: {} })
  const [writing, setWriting] = useState<Partial<Record<CategoryId, boolean>>>({})
  const [errors, setErrors] = useState<Partial<Record<CategoryId, string>>>({})
  const [saveStatus, setSaveStatus] = useState<CaptionSaveStatus>('idle')
  const stateRef = useRef(state)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const inFlight = useRef(new Set<CategoryId>())

  // The status right now: a game still marked "Not started" counts as in progress once it starts.
  const liveStatus = useGameStatus(game)
  const facts = useMemo(() => toCaptionFacts(game, liveStatus), [game, liveStatus])
  const currentFactsKey = useMemo(() => factsKey(facts), [facts])
  const setupComplete = isSetupComplete(game)

  const photoGroups = useMemo(
    () =>
      photoGroupsAll
        .filter((g) => g.photoIds.length > 0 && (CATEGORY_IDS as string[]).includes(g.id))
        .map((g) => ({ id: g.id as CategoryId, label: g.label, photoIds: g.photoIds })),
    [photoGroupsAll],
  )

  const writeNow = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const snapshot = stateRef.current
    setSaveStatus('saving')
    saveQueue.current = saveQueue.current
      .then(() => (Object.keys(snapshot.groups).length ? kvSet(CAPTIONS_KEY, snapshot) : kvDelete(CAPTIONS_KEY)))
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'))
    return saveQueue.current
  }, [])

  /** Updates state; saves right away, or after a short pause while typing. */
  const commit = useCallback(
    (next: StoredCaptions, debounce = false) => {
      stateRef.current = next
      setState(next)
      if (!debounce) {
        void writeNow()
        return
      }
      setSaveStatus('saving')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void writeNow(), CAPTION_SAVE_DELAY_MS)
    },
    [writeNow],
  )

  // Load once.
  useEffect(() => {
    let stop = false
    kvGet(CAPTIONS_KEY)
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

  // Don't lose an edit typed just before leaving or closing the page.
  useEffect(() => {
    const flush = () => {
      if (timer.current) void writeNow()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      flush()
    }
  }, [writeNow])

  const updateGroup = useCallback(
    (groupId: CategoryId, fn: (g: GroupCaptions) => GroupCaptions, debounce = false) => {
      const current = stateRef.current
      const g = current.groups[groupId]
      if (!g) return
      commit({ ...current, groups: { ...current.groups, [groupId]: fn(g) } }, debounce)
    },
    [commit],
  )

  const write = useCallback(
    async (groupId: CategoryId, opts: { more?: boolean } = {}) => {
      const group = photoGroups.find((g) => g.id === groupId)
      if (!group || !setupComplete || inFlight.current.has(groupId)) return
      inFlight.current.add(groupId)
      setWriting((w) => ({ ...w, [groupId]: true }))
      setErrors((e) => ({ ...e, [groupId]: undefined }))
      const prev = stateRef.current.groups[groupId]
      const variant = (prev?.variant ?? -1) + 1
      // Only AI descriptions are sent, and only in AI mode. Demo placeholders say nothing real.
      const descriptions =
        aiStatus === 'live'
          ? group.photoIds
              .map((id) => analyses[id])
              .filter((a) => a?.source === 'ai' && a.description)
              .slice(0, MAX_DESCRIPTIONS)
              .map((a) => a.description.slice(0, 240))
          : []
      try {
        const data = await postCaptions({
          facts,
          group: { groupId, photoCount: group.photoIds.length, descriptions },
          variant,
        }, apiHeaders())
        if (data.usage) {
          recordUsage({ at: new Date().toISOString(), runId: newId(), photos: 0, kind: 'captions', ...data.usage })
        }
        const source: CaptionOption['source'] = data.mode === 'live' ? 'ai' : 'template'
        const kept = opts.more && prev?.selectedId ? prev.options.filter((o) => o.id === prev.selectedId) : []
        const seen = new Set(kept.map((o) => o.text.trim()))
        const fresh: CaptionOption[] = []
        for (const c of data.captions) {
          if (typeof c?.text !== 'string' || !(TONE_IDS as string[]).includes(c.tone)) continue
          const text = c.text.trim()
          if (!text || seen.has(text)) continue
          seen.add(text)
          fresh.push({ id: newId(), tone: c.tone, text, original: text, source })
        }
        if (fresh.length === 0) throw new Error('No captions came back. Try again.')
        const options = [...kept, ...fresh].slice(0, MAX_OPTIONS)
        const current = stateRef.current
        commit({
          ...current,
          groups: {
            ...current.groups,
            [groupId]: {
              options,
              selectedId: kept[0]?.id ?? null,
              photoIds: [...group.photoIds],
              factsKey: currentFactsKey,
              variant,
              writtenAt: new Date().toISOString(),
            },
          },
        })
      } catch (err) {
        if (err instanceof AccessDenied) void lock()
        setErrors((e) => ({ ...e, [groupId]: err instanceof Error ? err.message : 'Couldn’t write captions.' }))
      } finally {
        inFlight.current.delete(groupId)
        setWriting((w) => ({ ...w, [groupId]: false }))
      }
    },
    [photoGroups, setupComplete, aiStatus, analyses, facts, currentFactsKey, recordUsage, commit, apiHeaders, lock],
  )

  const writeMissing = useCallback(async () => {
    for (const g of photoGroups) {
      if (!stateRef.current.groups[g.id]) await write(g.id)
    }
  }, [photoGroups, write])

  const editOption = useCallback(
    (groupId: CategoryId, optionId: string, text: string) =>
      updateGroup(groupId, (g) => ({ ...g, options: g.options.map((o) => (o.id === optionId ? { ...o, text } : o)) }), true),
    [updateGroup],
  )

  const resetOption = useCallback(
    (groupId: CategoryId, optionId: string) =>
      updateGroup(groupId, (g) => ({ ...g, options: g.options.map((o) => (o.id === optionId ? { ...o, text: o.original } : o)) })),
    [updateGroup],
  )

  const selectOption = useCallback(
    (groupId: CategoryId, optionId: string | null) => updateGroup(groupId, (g) => ({ ...g, selectedId: optionId })),
    [updateGroup],
  )

  const clearCaptions = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const empty: StoredCaptions = { schemaVersion: 1, groups: {} }
    stateRef.current = empty
    setState(empty)
    setErrors({})
    setSaveStatus('idle')
    saveQueue.current = saveQueue.current.then(() => kvDelete(CAPTIONS_KEY))
    await saveQueue.current
  }, [])

  const value = useMemo<CaptionsValue>(
    () => ({
      loaded: loaded && organizeLoaded,
      groups: state.groups,
      facts,
      currentFactsKey,
      setupComplete,
      photoGroups,
      writing,
      errors,
      saveStatus,
      write,
      writeMissing,
      editOption,
      resetOption,
      selectOption,
      clearCaptions,
    }),
    [loaded, organizeLoaded, state, facts, currentFactsKey, setupComplete, photoGroups, writing, errors, saveStatus, write, writeMissing, editOption, resetOption, selectOption, clearCaptions],
  )
  return <CaptionsContext.Provider value={value}>{children}</CaptionsContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useCaptions(): CaptionsValue {
  const value = useContext(CaptionsContext)
  if (!value) throw new Error('useCaptions must be used inside <CaptionsProvider>')
  return value
}
