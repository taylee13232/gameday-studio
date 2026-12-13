// Test configuration. Kept separate from vite.config.ts so tests run in a
// simulated browser (jsdom) without starting the Cloudflare Worker runtime.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts'],
    restoreMocks: true,
    // Whole-workflow UI tests take several seconds when every test file runs in parallel.
    testTimeout: 15_000,
  },
})
