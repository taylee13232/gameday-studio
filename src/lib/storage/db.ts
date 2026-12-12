// Minimal key-value storage on top of the browser's IndexedDB.
// Everything stays in this browser on this device; nothing is sent to a server.
// IndexedDB is used (rather than localStorage) because later stages store photos,
// which are far too large for localStorage.

const DB_NAME = 'gameday-studio'
const DB_VERSION = 1
const STORE = 'kv'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support on-device storage.'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => {
      const db = request.result
      // If another tab upgrades the database, close so it isn't blocked.
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open on-device storage.'))
    request.onblocked = () => reject(new Error('On-device storage is blocked by another open tab.'))
  })
  // Allow a retry after a failure instead of caching the rejection.
  dbPromise.catch(() => {
    dbPromise = null
  })
  return dbPromise
}

function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const request = op(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(tx.error ?? new Error('On-device storage failed.'))
        tx.onabort = () => reject(tx.error ?? new Error('On-device storage was interrupted.'))
      }),
  )
}

export function kvGet<T>(key: string): Promise<T | undefined> {
  return run<T | undefined>('readonly', (s) => s.get(key) as IDBRequest<T | undefined>)
}

export function kvSet(key: string, value: unknown): Promise<void> {
  return run('readwrite', (s) => s.put(value, key)).then(() => undefined)
}

export function kvDelete(key: string): Promise<void> {
  return run('readwrite', (s) => s.delete(key)).then(() => undefined)
}

/**
 * Asks the browser to keep this site's data instead of clearing it when space
 * runs low. Browsers may say no; the app works either way.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

/** Test helper: forget the cached connection (used with fake-indexeddb). */
export function resetDbConnectionForTests(): void {
  dbPromise = null
}
