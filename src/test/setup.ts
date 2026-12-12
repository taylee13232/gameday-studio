// Runs before every test file.
import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto' // in-memory IndexedDB, so storage can be tested
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// jsdom lacks scrollIntoView.
Element.prototype.scrollIntoView = function scrollIntoView() {}
