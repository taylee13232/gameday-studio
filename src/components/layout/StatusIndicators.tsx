import { AlertTriangle, Check, CloudOff, Loader2 } from 'lucide-react'
import { usePhotos } from '../../state/PhotosContext.tsx'
import { useSession } from '../../state/SessionContext.tsx'
import { useAi } from '../../state/AiContext.tsx'
import type { AiStatus } from '../../state/AiContext.tsx'
import { AccessCodeControl } from '../ai/AccessCode.tsx'
import { cx } from '../styles.ts'

function formatSavedTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** "Saved on this device" indicator. Announced politely to screen readers. */
export function SaveIndicator({ compact = false }: { compact?: boolean }) {
  const { save: gameSave, game } = useSession()
  const { readyCount, progress } = usePhotos()
  // Photos are saved as they're added, so they count as saved work too.
  const save =
    progress && gameSave.status !== 'error'
      ? { ...gameSave, status: 'saving' as const }
      : gameSave.status === 'idle' && readyCount > 0
        ? { status: 'saved' as const, savedAt: undefined }
        : gameSave
  let content
  switch (save.status) {
    case 'loading':
      content = (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading saved work…
        </>
      )
      break
    case 'saving':
      content = (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving…
        </>
      )
      break
    case 'saved':
      content = (
        <>
          <Check className="size-3.5 text-ok" aria-hidden />
          <span>
            Saved on this device
            {!compact && save.savedAt && <span className="text-ink-500"> · {formatSavedTime(save.savedAt)}</span>}
          </span>
        </>
      )
      break
    case 'error':
      content = (
        <>
          <AlertTriangle className="size-3.5 text-bad" aria-hidden />
          <span className="text-bad" title={save.error}>
            Couldn’t save{!compact && save.error ? `: ${save.error}` : ''}
          </span>
        </>
      )
      break
    default:
      content = (
        <>
          <CloudOff className="size-3.5" aria-hidden /> {game.team || game.opponent ? 'Not saved yet' : 'Nothing to save yet'}
        </>
      )
  }
  return (
    <p role="status" aria-live="polite" className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-400">
      {content}
    </p>
  )
}

export function AiModeBadge({ status }: { status: AiStatus }) {
  const { aiAvailable } = useAi()
  const map: Record<AiStatus, { dot: string; label: string; detail: string }> = {
    checking: { dot: 'bg-ink-500', label: 'Checking AI…', detail: 'Contacting the server.' },
    demo: {
      dot: 'bg-warn',
      label: 'AI: Demo mode',
      detail: 'No AI service is connected. Nothing is sent to an AI provider.',
    },
    live: {
      dot: 'bg-ok',
      label: 'AI: Connected',
      detail: 'Photos are sent to Anthropic only when you choose to organize with AI.',
    },
    offline: { dot: 'bg-bad', label: 'Server unreachable', detail: 'The app server could not be reached.' },
  }
  const s =
    status === 'demo' && aiAvailable
      ? { ...map.demo, detail: 'Paid AI is set up on this server but locked on this device. Nothing is sent to an AI provider.' }
      : map[status]
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-850 px-3 py-2.5">
      <p className="flex items-center gap-2 text-[12px] font-medium text-ink-300">
        <span className={cx('size-2 rounded-full', s.dot)} aria-hidden />
        {s.label}
      </p>
      <p className="mt-1 text-[11px] leading-snug text-ink-500">{s.detail}</p>
      <AccessCodeControl />
    </div>
  )
}
