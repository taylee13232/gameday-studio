import { ArrowRight, CalendarDays, Check, ClipboardList, HardDrive, Images, LayoutGrid, MapPin, MessageSquareText, Send, Trash2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { StartNewGameButton } from '../components/StartNewGameButton.tsx'
import { Badge, Button, ButtonLink, Card, CardHeader, ConfirmDialog } from '../components/ui.tsx'
import { deleteAllLocalData } from '../lib/storage/db.ts'
import { cx } from '../components/styles.ts'
import {
  formatGameDate,
  formatGameTime,
  hasAnyInput,
  isSetupComplete,
  needsScore,
  platformLabel,
  setupChecklist,
  sportLabel,
} from '../lib/gameInfo.ts'
import { HOME_AWAY } from '../lib/options.ts'
import { useCaptions } from '../state/CaptionsContext.tsx'
import { isReady, useWorkspace } from '../state/WorkspaceContext.tsx'
import { useOrganize } from '../state/OrganizeContext.tsx'
import { usePhotos } from '../state/PhotosContext.tsx'
import { useSession } from '../state/SessionContext.tsx'

function formatRestoredTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function RestoredBanner() {
  const { restored, dismissRestored } = useSession()
  if (!restored) return null
  const when = formatRestoredTime(restored.savedAt)
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-volt/25 bg-volt/[0.06] p-4 sm:flex-row sm:items-center">
      <div className="flex-1">
        <p className="text-sm font-semibold">Welcome back. Resume your last session?</p>
        <p className="mt-0.5 text-[13px] text-ink-400">
          Your game information was restored from this device{when && `, last saved ${when}`}.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <ButtonLink to="/setup" variant="primary" size="sm" onClick={dismissRestored}>
          Resume
        </ButtonLink>
        <StartNewGameButton size="sm" />
        <button
          type="button"
          onClick={dismissRestored}
          className="grid size-8 place-items-center rounded-lg text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          aria-label="Dismiss"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}

function CurrentGameCard() {
  const { game } = useSession()
  const { readyCount } = usePhotos()

  if (!hasAnyInput(game)) {
    return (
      <Card className="relative overflow-hidden [contain:paint]">
        <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-volt/[0.07] blur-3xl" aria-hidden />
        <div className="relative flex flex-col items-start gap-4 p-6 sm:p-8">
          <span className="grid size-11 place-items-center rounded-xl border border-ink-600 bg-ink-800">
            <ClipboardList className="size-5 text-volt" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight">Set up today’s game</h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-400">
              Start with the matchup, date and platform. These verified details are the only game facts GameDay
              Studio will use when it drafts captions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink to="/setup" variant="primary">
              Start game setup <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
            {readyCount > 0 && (
              <>
                <ButtonLink to="/upload">
                  {readyCount} {readyCount === 1 ? 'photo' : 'photos'} added
                </ButtonLink>
                <StartNewGameButton />
              </>
            )}
          </div>
        </div>
      </Card>
    )
  }

  const complete = isSetupComplete(game)
  const missing = setupChecklist(game).filter((i) => !i.done)
  const sport = sportLabel(game)
  const date = formatGameDate(game.date)
  const time = formatGameTime(game.time)
  const side = HOME_AWAY.find((h) => h.id === game.homeAway)?.label
  const showScore = needsScore(game.status) && game.teamScore !== '' && game.opponentScore !== ''

  return (
    <Card className="relative overflow-hidden [contain:paint]">
      <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-volt/[0.06] blur-3xl" aria-hidden />
      <div className="relative p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <p className="eyebrow">Current game</p>
          {complete ? (
            <Badge tone="ok">
              <Check className="size-3" aria-hidden /> Setup complete
            </Badge>
          ) : (
            <Badge tone="warn">
              {missing.length} required {missing.length === 1 ? 'item' : 'items'} missing
            </Badge>
          )}
          {game.platform && <Badge>{platformLabel(game.platform)}</Badge>}
          {readyCount > 0 && <Badge>{readyCount} {readyCount === 1 ? 'photo' : 'photos'}</Badge>}
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
          <div className="min-w-0">
            <p className="eyebrow">{side ?? 'Team'}</p>
            <p className="mt-1 line-clamp-2 font-display text-lg leading-tight font-bold tracking-tight break-words sm:text-2xl">
              {game.team.trim() || <span className="text-ink-500">Your team</span>}
            </p>
          </div>
          {showScore ? (
            <div className="rounded-lg border border-ink-600 bg-ink-900 px-3 py-1.5 text-center">
              <p className="font-display text-xl font-bold tabular-nums sm:text-2xl">
                {game.teamScore}
                <span className="mx-1.5 text-ink-500">–</span>
                {game.opponentScore}
              </p>
              <p className="eyebrow !text-[9px]">{game.status === 'final' ? 'Final' : 'Live'}</p>
            </div>
          ) : (
            <span className="font-display text-sm font-semibold text-ink-500">VS</span>
          )}
          <div className="min-w-0 text-right">
            <p className="eyebrow">Opponent</p>
            <p className="mt-1 line-clamp-2 font-display text-lg leading-tight font-bold tracking-tight break-words sm:text-2xl">
              {game.opponent.trim() || <span className="text-ink-500">Opponent</span>}
            </p>
          </div>
        </div>

        <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-ink-300">
          {sport && (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Sport</dt>
              <dd>{sport}</dd>
            </div>
          )}
          {date && (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Date</dt>
              <CalendarDays className="size-3.5 text-ink-500" aria-hidden />
              <dd>
                {date}
                {time && ` · ${time}`}
              </dd>
            </div>
          )}
          {game.venue.trim() && (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Venue</dt>
              <MapPin className="size-3.5 text-ink-500" aria-hidden />
              <dd>{game.venue.trim()}</dd>
            </div>
          )}
        </dl>

        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-ink-700 pt-4">
          <ButtonLink to="/setup" variant={complete ? 'secondary' : 'primary'}>
            {complete ? 'Edit game setup' : 'Continue setup'} <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
          <StartNewGameButton />
        </div>
      </div>
    </Card>
  )
}

interface Step {
  label: string
  description: string
  icon: LucideIcon
  state: 'done' | 'active' | 'todo' | 'soon'
  to?: string
}

function WorkflowCard() {
  const { game } = useSession()
  const { readyCount } = usePhotos()
  const setupState: Step['state'] = isSetupComplete(game) ? 'done' : hasAnyInput(game) ? 'active' : 'todo'
  const uploadState: Step['state'] = readyCount > 0 ? 'done' : 'todo'
  const { groups, unanalyzed, mode } = useOrganize()
  const organized = groups.reduce((n, g) => n + g.photoIds.length, 0)
  const { groups: captionGroups, photoGroups } = useCaptions()
  const captioned = photoGroups.filter((g) => captionGroups[g.id]).length
  const pickedCount = photoGroups.filter((g) => captionGroups[g.id]?.selectedId).length
  const captionsState: Step['state'] =
    photoGroups.length > 0 && pickedCount === photoGroups.length ? 'done' : captioned > 0 ? 'active' : 'todo'
  const { posts, lastExportAt } = useWorkspace()
  const readyPosts = posts.filter(isReady).length
  const workspaceState: Step['state'] = lastExportAt ? 'done' : readyPosts > 0 ? 'active' : 'todo'
  const organizeState: Step['state'] = organized === 0 ? 'todo' : unanalyzed.length > 0 ? 'active' : 'done'
  const steps: Step[] = [
    { label: 'Game Setup', description: 'Matchup, date and platform', icon: ClipboardList, state: setupState, to: '/setup' },
    { label: 'Upload photos', description: readyCount > 0 ? `${readyCount} photo${readyCount === 1 ? '' : 's'} added` : 'Add the game’s photos', icon: Images, state: uploadState, to: '/upload' },
    { label: 'Organize', description: organized > 0 ? `${organized} photos grouped${mode === 'demo' ? ' (demo)' : ''}` : 'Group similar shots', icon: LayoutGrid, state: organizeState, to: '/organize' },
    {
      label: 'Captions',
      description: captioned > 0 ? `${pickedCount} of ${photoGroups.length} groups have a caption picked` : 'Draft caption options',
      icon: MessageSquareText,
      state: captionsState,
      to: '/captions',
    },
    {
      label: 'Workspace',
      description: lastExportAt ? `Exported ${new Date(lastExportAt).toLocaleDateString()}` : readyPosts > 0 ? `${readyPosts} ${readyPosts === 1 ? 'post' : 'posts'} ready to export` : 'Assemble final posts',
      icon: Send,
      state: workspaceState,
      to: '/workspace',
    },
  ]
  const stateBadge: Record<Step['state'], { tone: 'ok' | 'warn' | 'neutral'; label: string }> = {
    done: { tone: 'ok', label: 'Complete' },
    active: { tone: 'warn', label: 'In progress' },
    todo: { tone: 'neutral', label: 'Not started' },
    soon: { tone: 'neutral', label: 'Coming soon' },
  }

  return (
    <Card>
      <CardHeader eyebrow="Workflow" title="Game-day pipeline" description="Work through each step in order. Everything saves on this device as you go." />
      <ol className="divide-y divide-ink-700">
        {steps.map((step, i) => {
          const Icon = step.icon
          const b = stateBadge[step.state]
          const inner = (
            <>
              <span
                className={cx(
                  'grid size-8 shrink-0 place-items-center rounded-lg border text-[12px] font-semibold',
                  step.state === 'done'
                    ? 'border-ok/30 bg-ok/10 text-ok'
                    : step.state === 'soon'
                      ? 'border-ink-700 text-ink-500'
                      : 'border-ink-600 bg-ink-800 text-volt',
                )}
                aria-hidden
              >
                {step.state === 'done' ? <Check className="size-4" /> : <Icon className="size-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cx('block text-sm font-medium', step.state === 'soon' && 'text-ink-400')}>
                  <span className="text-ink-500 tabular-nums">{i + 1}.</span> {step.label}
                </span>
                <span className="block truncate text-[12px] text-ink-500">{step.description}</span>
              </span>
              <Badge tone={b.tone}>{b.label}</Badge>
            </>
          )
          return (
            <li key={step.label}>
              {step.to ? (
                <ButtonLinkRow to={step.to}>{inner}</ButtonLinkRow>
              ) : (
                <div className="flex items-center gap-3 px-5 py-3">{inner}</div>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

function ButtonLinkRow({ to, children }: { to: string; children: ReactNode }) {
  return (
    <ButtonLink
      to={to}
      variant="ghost"
      className="!flex !h-auto w-full !justify-start gap-3 !rounded-none px-5 py-3 text-left !font-normal !whitespace-normal !text-ink-100"
    >
      {children}
    </ButtonLink>
  )
}

function SavingInfoCard() {
  return (
    <Card>
      <CardHeader
        eyebrow="Your data"
        title="How your work is saved"
        description="GameDay Studio saves automatically, in this browser on this device. Nothing is stored on our servers."
        action={<HardDrive className="size-4 shrink-0 text-ink-500" aria-hidden />}
      />
      <ul className="space-y-2.5 px-5 py-4 text-[13px] leading-relaxed text-ink-300">
        <li>
          <span className="text-ink-100">Refreshing or closing the page is safe.</span> Your work is here when you come
          back.
        </li>
        <li>Saved work isn’t synced. It won’t appear on another device or in another browser.</li>
        <li>Private or incognito windows delete everything when they close.</li>
        <li>Clearing your browser’s history or site data deletes saved work.</li>
        <li>
          <span className="text-ink-100">Safari:</span> Safari may remove a site’s saved data if you haven’t used the
          site in your last 7 days of using Safari. This doesn’t apply to web apps added to the Home Screen, and
          visiting the site again resets the count.
        </li>
        <li>If your device is low on storage, saving can fail. You’ll see a warning if it does.</li>
      </ul>
      <DeleteAllData />
    </Card>
  )
}

function DeleteAllData() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="border-t border-ink-700 px-5 py-4">
      <Button size="sm" variant="ghost" className="-ml-3 !h-auto !whitespace-normal py-1.5 text-left text-bad" onClick={() => setOpen(true)}>
        <Trash2 className="size-3.5" aria-hidden /> Delete all GameDay Studio data from this device
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={open}
        busy={busy}
        title="Delete everything from this device?"
        body="This deletes the game, photos, groups, captions and posts, plus AI settings: the access code, your agreement to share photos, the cost history, and the downloaded on-device AI model. Your original photo files elsewhere on your device aren’t affected. This can’t be undone."
        confirmLabel="Delete everything"
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setBusy(true)
          deleteAllLocalData()
            .then(() => window.location.assign('/'))
            .catch((err: unknown) => {
              setBusy(false)
              setOpen(false)
              setError(`Couldn’t delete everything: ${err instanceof Error ? err.message : 'unknown error'}. Close other GameDay Studio tabs and try again.`)
            })
        }}
      />
    </div>
  )
}

export function DashboardPage() {
  const { loaded } = useSession()
  return (
    <div>
      <div className="mb-6">
        <p className="eyebrow">Dashboard</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight sm:text-[28px]">Game day, organized.</h1>
        <p className="mt-1.5 text-sm text-ink-400">Set up the game, then turn the day’s photos into ready-to-post content.</p>
      </div>

      <RestoredBanner />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          {loaded ? <CurrentGameCard /> : <div className="h-56 animate-pulse rounded-xl border border-ink-700 bg-ink-850" />}
          <WorkflowCard />
        </div>
        <div className="min-w-0">
          <SavingInfoCard />
        </div>
      </div>
    </div>
  )
}
