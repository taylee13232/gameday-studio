// Data shapes shared by the browser app (src/) and the Worker (worker/).

/** "live" = a real AI key is configured on the server; "demo" = no key, demo data only. */
export type AiMode = 'live' | 'demo'

export interface HealthResponse {
  ok: true
  service: 'gameday-studio'
  /** demo unless this request carried the right access code (and AI is set up). */
  aiMode: AiMode
  /** The server has paid AI set up behind an access code. */
  aiAvailable: boolean
  /** The model that analyzes photos (in demo mode: the one that would be used). */
  analysisModel: string
  /** Photos per analysis request. */
  analysisBatchSize: number
}

export type PlatformId = 'instagram' | 'x' | 'facebook' | 'linkedin' | 'tiktok' | 'threads'
export type HomeAway = 'home' | 'away' | 'neutral'
export type GameStatus = 'upcoming' | 'in-progress' | 'final'

/**
 * Game information entered by the user. These are the only facts captions may
 * use (Stage 5). Scores are kept as digit strings so form inputs stay simple;
 * an empty string means "not entered".
 */
export interface GameInfo {
  /** Sport id from the sport list, or 'other' (see sportOther). Empty = not chosen. */
  sport: string
  sportOther: string
  team: string
  opponent: string
  homeAway: HomeAway
  /** Local calendar date, YYYY-MM-DD. */
  date: string
  /** Optional start time, HH:MM (24h). */
  time: string
  /** IANA time zone the date and time are in. Empty = this device's time zone. */
  timeZone: string
  venue: string
  /** Optional occasion, e.g. "Senior Night" or "Conference opener". */
  occasion: string
  status: GameStatus
  teamScore: string
  opponentScore: string
  /** Verified facts the user wants captions to draw on. */
  notes: string
  platform: PlatformId | ''
  /** Social handle without the leading @. */
  teamHandle: string
  hashtags: string
}
