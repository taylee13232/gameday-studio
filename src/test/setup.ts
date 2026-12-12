// Runs before every test file.
import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto' // in-memory IndexedDB, so storage can be tested
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// jsdom lacks scrollIntoView.
if (typeof Element !== 'undefined') Element.prototype.scrollIntoView = function scrollIntoView() {}

// jsdom lacks object URLs; give each Blob a fake but unique URL.
let urlCounter = 0
URL.createObjectURL = () => `blob:test/${++urlCounter}`
URL.revokeObjectURL = () => undefined

// The test environment's IndexedDB stand-in can't copy jsdom Blob objects (it
// turns them into {}), but real browsers store Blobs fine. For tests only, copy
// values while keeping Blobs as they are. Real-browser storage is verified in Chrome.
const keepBlobsClone = <T>(value: T): T => {
  if (value instanceof Blob) return value
  if (Array.isArray(value)) return value.map(keepBlobsClone) as T
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, keepBlobsClone(v)])) as T
  }
  return value
}
globalThis.structuredClone = keepBlobsClone as typeof structuredClone
