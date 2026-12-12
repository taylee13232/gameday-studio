// Holds the current game session and saves it automatically to this device.
//
// - Loads any saved session on startup ("restored from a previous visit").
// - Saves ~400 ms after the last change, and immediately when the page is
//   hidden or closed.
// - Closing safety net: IndexedDB saves are asynchronous, and a browser may shut
//   a closing page down before one finishes. So when the page is hidden or
//   closed, a copy of any unconfirmed save is also written synchronously to
//   localStorage (same device, small text record only). On the next load the
//   newer of the two copies wins, and the backup is removed once IndexedDB has it.
// - Saves run one at a time, so an older save can never overwrite a newer one.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { GameInfo } from '../../shared/types.ts'
import { EMPTY_GAME, hasAnyInput, sanitizeGame } from '../lib/gameInfo.ts'
import { kvDelete, kvGet, kvSet, requestPersistentStorage } from '../lib/storage/db.ts'

export const SESSION_KEY = 'session:v1'
export const SAVE_DELAY_MS = 400
export const BACKUP_KEY = 'gameday-studio:session-backup'

interface StoredSession {
  schemaVersion: 1
  game: GameInfo
  updatedAt: string
}

export type SaveStatus = 'loading' | 'idle' | 'saving' | 'saved' | 'error'

export interface SaveState {
  status: SaveStatus
  savedAt?: string
  error?: string
}

interface SessionValue {
  loaded: boolean
  game: GameInfo
  updateGame: (patch: Partial<GameInfo>) => void
  save: SaveState
  /** Set when a saved session from an earlier visit was found on startup. */
  restored: { savedAt: string } | null
  dismissRestored: () => void
  startNewGame: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

function writeBackup(record: StoredSession): void {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record))
  } catch {
    // Storage unavailable or full; the IndexedDB save is still attempted.
  }
}

function readBackup(): StoredSession | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredSession
    return parsed && parsed.schemaVersion === 1 && typeof parsed.updatedAt === 'string' ? parsed : null
  } catch {
    return null
  }
}

function clearBackup(): void {
  try {
    localStorage.removeItem(BACKUP_KEY)
  } catch {
    // ignore
  }
}

/** Picks the most recently saved copy. ISO timestamps compare correctly as strings. */
function newest(a: StoredSession | null | undefined, b: StoredSession | null): StoredSession | null {
  const valid = (r: StoredSession | null | undefined) => (r && r.schemaVersion === 1 ? r : null)
  const x = valid(a)
  const y = valid(b)
  if (!x) return y
  if (!y) return x
  return y.updatedAt > x.updatedAt ? y : x
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [game, setGame] = useState<GameInfo>(EMPTY_GAME)
  const [loaded, setLoaded] = useState(false)
  const [save, setSave] = useState<SaveState>({ status: 'loading' })
  const [restored, setRestored] = useState<{ savedAt: string } | null>(null)

  const gameRef = useRef(game)
  const dirtyRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const persistAskedRef = useRef(false)
  /** The latest save that IndexedDB hasn't confirmed yet. */
  const pendingRef = useRef<StoredSession | null>(null)

  /** Saves pending changes. `urgent` = the page is being hidden or closed. */
  const flush = useCallback((urgent = false) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!dirtyRef.current) {
      // Nothing new, but a save may still be in flight: back it up if closing.
      if (urgent && pendingRef.current) writeBackup(pendingRef.current)
      return queueRef.current
    }
    dirtyRef.current = false
    const record: StoredSession = {
      schemaVersion: 1,
      game: gameRef.current,
      updatedAt: new Date().toISOString(),
    }
    pendingRef.current = record
    if (urgent) writeBackup(record)
    setSave((s) => ({ ...s, status: 'saving' }))
    queueRef.current = queueRef.current
      .then(() => kvSet(SESSION_KEY, record))
      .then(() => {
        if (pendingRef.current === record) {
          pendingRef.current = null
          clearBackup() // IndexedDB now has the latest copy
        }
        // Only report "saved" if nothing changed while this save was running.
        if (!dirtyRef.current) setSave({ status: 'saved', savedAt: record.updatedAt })
        if (!persistAskedRef.current) {
          persistAskedRef.current = true
          void requestPersistentStorage()
        }
      })
      .catch((err: unknown) => {
        dirtyRef.current = true // keep the change so the next edit retries it
        setSave({ status: 'error', error: errorMessage(err) })
      })
    return queueRef.current
  }, [])

  // Load once on startup.
  useEffect(() => {
    let cancelled = false
    const backup = readBackup()
    kvGet<StoredSession>(SESSION_KEY)
      .then((fromDb) => {
        if (cancelled) return
        const stored = newest(fromDb, backup)
        if (stored) {
          const restoredGame = sanitizeGame(stored.game)
          gameRef.current = restoredGame
          setGame(restoredGame)
          if (hasAnyInput(restoredGame)) setRestored({ savedAt: stored.updatedAt })
          setSave({ status: 'saved', savedAt: stored.updatedAt })
          if (stored === backup && backup !== null) {
            // The backup is newer than IndexedDB (the page closed mid-save): move it over.
            dirtyRef.current = true
            void flush()
          } else if (backup) {
            clearBackup()
          }
        } else {
          setSave({ status: 'idle' })
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // IndexedDB failed; fall back to the backup copy if there is one.
        if (backup) {
          const restoredGame = sanitizeGame(backup.game)
          gameRef.current = restoredGame
          setGame(restoredGame)
        }
        setSave({ status: 'error', error: errorMessage(err) })
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [flush])

  const updateGame = useCallback(
    (patch: Partial<GameInfo>) => {
      const next = { ...gameRef.current, ...patch }
      gameRef.current = next
      setGame(next)
      dirtyRef.current = true
      setSave((s) => (s.status === 'error' ? s : { ...s, status: 'saving' }))
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => void flush(), SAVE_DELAY_MS)
    },
    [flush],
  )

  // Save immediately when the tab is hidden or the page is closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush(true)
    }
    const onPageHide = () => void flush(true)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      void flush()
    }
  }, [flush])

  const startNewGame = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    dirtyRef.current = false
    pendingRef.current = null
    await queueRef.current.catch(() => undefined)
    try {
      clearBackup()
      await kvDelete(SESSION_KEY)
      gameRef.current = EMPTY_GAME
      setGame(EMPTY_GAME)
      setRestored(null)
      setSave({ status: 'idle' })
    } catch (err) {
      setSave({ status: 'error', error: errorMessage(err) })
      throw err
    }
  }, [])

  const dismissRestored = useCallback(() => setRestored(null), [])

  const value = useMemo<SessionValue>(
    () => ({ loaded, game, updateGame, save, restored, dismissRestored, startNewGame }),
    [loaded, game, updateGame, save, restored, dismissRestored, startNewGame],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// eslint-disable-next-line react/only-export-components -- hook belongs with its provider
export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside <SessionProvider>')
  return value
}

function errorMessage(err: unknown): string {
  if (err instanceof DOMException && err.name === 'QuotaExceededError')
    return 'This device is out of storage space for this site.'
  return err instanceof Error ? err.message : 'Unknown storage error.'
}
