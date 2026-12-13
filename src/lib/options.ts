// Option lists for the Game Setup form.
import type { GameStatus, HomeAway, PlatformId } from '../../shared/types.ts'

export const SPORTS = [
  { id: 'basketball', label: 'Basketball' },
  { id: 'football', label: 'Football' },
  { id: 'soccer', label: 'Soccer' },
  { id: 'volleyball', label: 'Volleyball' },
  { id: 'baseball', label: 'Baseball' },
  { id: 'softball', label: 'Softball' },
  { id: 'ice-hockey', label: 'Ice Hockey' },
  { id: 'lacrosse', label: 'Lacrosse' },
  { id: 'field-hockey', label: 'Field Hockey' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'golf', label: 'Golf' },
  { id: 'track-field', label: 'Track & Field' },
  { id: 'cross-country', label: 'Cross Country' },
  { id: 'swimming-diving', label: 'Swimming & Diving' },
  { id: 'wrestling', label: 'Wrestling' },
  { id: 'rowing', label: 'Rowing' },
  { id: 'other', label: 'Other…' },
] as const

export const HOME_AWAY: { id: HomeAway; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'away', label: 'Away' },
  { id: 'neutral', label: 'Neutral' },
]

export const GAME_STATUSES: { id: GameStatus; label: string }[] = [
  { id: 'upcoming', label: 'Not started' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'final', label: 'Final' },
]

/**
 * Social platforms. Character limits and other platform rules are added and
 * checked against each platform's current official guidance in Stage 5. They
 * are deliberately not listed here yet.
 */
export const PLATFORMS: { id: PlatformId; label: string; description: string }[] = [
  { id: 'instagram', label: 'Instagram', description: 'Photo and carousel posts' },
  { id: 'x', label: 'X', description: 'Short posts with photos' },
  { id: 'facebook', label: 'Facebook', description: 'Page posts and albums' },
  { id: 'linkedin', label: 'LinkedIn', description: 'Professional updates' },
  { id: 'tiktok', label: 'TikTok', description: 'Photo posts' },
  { id: 'threads', label: 'Threads', description: 'Conversational posts' },
]

/** Time zones offered for a game's start time; '' means this device's zone. */
export const TIME_ZONES = [
  { id: 'America/New_York', label: 'Eastern' },
  { id: 'America/Chicago', label: 'Central' },
  { id: 'America/Denver', label: 'Mountain' },
  { id: 'America/Phoenix', label: 'Arizona' },
  { id: 'America/Los_Angeles', label: 'Pacific' },
  { id: 'America/Anchorage', label: 'Alaska' },
  { id: 'Pacific/Honolulu', label: 'Hawaii' },
] as const
