// The game's status right now (see gameClock.ts), re-checked every 30 seconds
// so captions switch from "upcoming" to "in progress" when the game starts.
import { useEffect, useState } from 'react'
import type { GameStatus } from '../../shared/types.ts'
import { effectiveStatus } from './gameClock.ts'
import type { GameClockInput } from './gameClock.ts'

export function useGameStatus(game: GameClockInput): GameStatus {
  const { status, date, time, timeZone } = game
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (status !== 'upcoming') return
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [status])
  return effectiveStatus({ status, date, time, timeZone }, new Date(now))
}
