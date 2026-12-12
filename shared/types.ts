// Data shapes shared by the browser app (src/) and the Worker (worker/).

/** "live" = a real AI key is configured on the server; "demo" = no key, demo data only. */
export type AiMode = 'live' | 'demo'

export interface HealthResponse {
  ok: true
  service: 'gameday-studio'
  aiMode: AiMode
}
