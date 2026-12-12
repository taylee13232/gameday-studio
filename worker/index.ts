// GameDay Studio server (Cloudflare Worker).
// Only requests to /api/* reach this code; the website itself is served as
// static files. The AI key lives only here, as a secret, never in the browser.

import type { HealthResponse } from '../shared/types.ts'

export interface Env {
  /** Set in .dev.vars locally or as a Cloudflare secret. Optional: without it the app runs in demo mode. */
  ANTHROPIC_API_KEY?: string
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health' && request.method === 'GET') {
      const body: HealthResponse = {
        ok: true,
        service: 'gameday-studio',
        // Reports only whether a key exists, never the key itself.
        aiMode: env.ANTHROPIC_API_KEY ? 'live' : 'demo',
      }
      return json(body)
    }

    return json({ ok: false, error: 'Not found' }, 404)
  },
} satisfies ExportedHandler<Env>
