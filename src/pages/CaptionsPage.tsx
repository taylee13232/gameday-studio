import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCopy,
  FlaskConical,
  Info,
  Loader2,
  MessageSquareText,
  PenLine,
  RefreshCw,
  Sparkles,
  Undo2,
} from 'lucide-react'
import { MAX_OPTIONS, PLATFORM_LIMITS, TONES, factCheck, hashtagCount, platformLength } from '../../shared/captions.ts'
import type { CaptionFacts } from '../../shared/captions.ts'
import type { CategoryId } from '../../shared/analysis.ts'
import { estimateCaptions, formatUsd } from '../../shared/pricing.ts'
import { CaptionsConsentDialog } from '../components/ai/AiPanels.tsx'
import { cx } from '../components/styles.ts'
import { Badge, Button, ButtonLink, TextArea } from '../components/ui.tsx'
import { formatGameDate, platformLabel } from '../lib/gameInfo.ts'
import { useAi } from '../state/AiContext.tsx'
import { useCaptions } from '../state/CaptionsContext.tsx'
import type { CaptionOption, GroupCaptions } from '../state/CaptionsContext.tsx'
import { usePhotos } from '../state/PhotosContext.tsx'
import { useSession } from '../state/SessionContext.tsx'

const toneLabel = (id: string) => TONES.find((t) => t.id === id)?.label ?? id

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the older method.
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const s = new Set(a)
  return b.every((x) => s.has(x))
}

function DemoBanner() {
  return (
    <div role="note" className="flex gap-3 rounded-xl border border-warn/40 bg-warn/[0.08] p-4">
      <FlaskConical className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
      <div className="text-[13px] leading-relaxed">
        <p className="font-semibold tracking-wide text-warn">DEMO MODE: captions are templates, not AI-written</p>
        <p className="mt-1 text-ink-300">
          No AI service is connected, so captions are filled in from fixed templates using only your game details. They don’t
          describe the photos themselves. Nothing was sent to an AI service.
        </p>
      </div>
    </div>
  )
}

function FactsSummary({ facts }: { facts: CaptionFacts }) {
  const { game } = useSession()
  const score = facts.teamScore && facts.opponentScore ? `${facts.teamScore}–${facts.opponentScore}` : ''
  const status = { upcoming: 'Upcoming', 'in-progress': 'In progress', final: 'Final' }[facts.status]
  const items = [
    `${facts.team} ${facts.homeAway === 'away' ? 'at' : 'vs.'} ${facts.opponent}`,
    facts.sport,
    formatGameDate(game.date, 'short'),
    score ? `${status} ${score}` : status,
    facts.platform ? platformLabel(facts.platform) : '',
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-850 px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium tracking-wide text-ink-500 uppercase">Captions use only these game details</p>
        <p className="mt-1 text-[13px] text-ink-200">{items.join(' · ')}</p>
      </div>
      <ButtonLink to="/setup" size="sm" variant="ghost" className="-ml-3 self-start sm:ml-0 sm:self-center">
        <PenLine className="size-3.5" aria-hidden /> Edit game details
      </ButtonLink>
    </div>
  )
}

function OptionCard({
  groupId,
  option,
  selected,
  facts,
}: {
  groupId: CategoryId
  option: CaptionOption
  selected: boolean
  facts: CaptionFacts
}) {
  const { editOption, resetOption, selectOption } = useCaptions()
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current)
  }, [])

  const flags = useMemo(() => factCheck(option.text, facts), [option.text, facts])
  const limit = facts.platform ? PLATFORM_LIMITS[facts.platform] : null
  const length = platformLength(option.text, facts.platform)
  const tags = hashtagCount(option.text)
  const overLength = limit?.max != null && length > limit.max
  const overTags = limit?.maxHashtags != null && tags > limit.maxHashtags
  const edited = option.text !== option.original
  const empty = option.text.trim() === ''
  const textId = `caption-${option.id}`

  const copy = async () => {
    const ok = await copyText(option.text)
    setCopied(ok ? 'ok' : 'fail')
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopied(null), 2500)
  }

  return (
    <li
      className={cx(
        'flex flex-col gap-2.5 rounded-xl border p-3.5 transition-colors',
        selected ? 'border-volt/70 bg-volt/[0.04] ring-1 ring-volt/30' : 'border-ink-700 bg-ink-900',
      )}
      data-option-id={option.id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={selected ? 'volt' : 'neutral'}>{toneLabel(option.tone)}</Badge>
        {edited && <span className="text-[11px] text-ink-500">Edited</span>}
        {selected && (
          <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-volt">
            <Check className="size-3.5" aria-hidden /> Your pick
          </span>
        )}
      </div>
      <label htmlFor={textId} className="sr-only">
        {toneLabel(option.tone)} caption
      </label>
      <TextArea
        id={textId}
        value={option.text}
        rows={5}
        onChange={(e) => editOption(groupId, option.id, e.target.value)}
        invalid={overLength || overTags}
        className="min-h-32 resize-y text-[13.5px]"
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px]">
        <span className={cx('tabular-nums', overLength ? 'font-medium text-bad' : 'text-ink-500')}>
          {length.toLocaleString()}
          {limit?.max != null ? ` / ${limit.max.toLocaleString()}` : ''} characters
          {tags > 0 && (
            <span className={cx(overTags ? 'font-medium text-bad' : '')}>
              {' '}
              · {tags} {tags === 1 ? 'hashtag' : 'hashtags'}
              {limit?.maxHashtags != null ? ` / ${limit.maxHashtags}` : ''}
            </span>
          )}
        </span>
        {facts.platform && limit?.max == null && <span className="text-ink-500">{limit?.note}</span>}
      </div>
      {(overLength || overTags) && (
        <p className="text-[12px] text-bad" role="status">
          {overLength ? `Too long for ${platformLabel(facts.platform as NonNullable<typeof facts.platform>)}. ` : ''}
          {overTags ? `Too many hashtags (the limit is ${limit?.maxHashtags}).` : ''}
        </p>
      )}
      {flags.length > 0 && (
        <div className="rounded-lg border border-warn/30 bg-warn/[0.07] px-3 py-2 text-[12px] text-warn" role="status">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-3.5" aria-hidden /> Verify before posting
          </p>
          <ul className="mt-1 flex flex-col gap-0.5 text-ink-300">
            {flags.slice(0, 5).map((f, i) => (
              <li key={`${f.kind}-${f.text}-${i}`}>
                <span className="font-medium text-ink-100">“{f.text}”</span> {f.message}
              </li>
            ))}
            {flags.length > 5 && <li>…and {flags.length - 5} more.</li>}
          </ul>
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant={selected ? 'primary' : 'secondary'}
          aria-pressed={selected}
          disabled={empty && !selected}
          onClick={() => selectOption(groupId, selected ? null : option.id)}
        >
          {selected ? <Check className="size-3.5" aria-hidden /> : null}
          {selected ? 'Selected' : 'Use this caption'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void copy()} disabled={empty}>
          <ClipboardCopy className="size-3.5" aria-hidden />
          {copied === 'ok' ? 'Copied' : 'Copy'}
        </Button>
        {edited && (
          <Button size="sm" variant="ghost" onClick={() => resetOption(groupId, option.id)}>
            <Undo2 className="size-3.5" aria-hidden /> Undo edits
          </Button>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {copied === 'ok' ? 'Caption copied.' : copied === 'fail' ? 'Couldn’t copy.' : ''}
        </span>
      </div>
      {copied === 'fail' && <p className="text-[12px] text-bad">Couldn’t copy. Select the text and copy it yourself.</p>}
    </li>
  )
}

function GroupCaptionsSection({
  group,
  captions,
  onWrite,
}: {
  group: { id: CategoryId; label: string; photoIds: string[] }
  captions: GroupCaptions | undefined
  onWrite: (groupId: CategoryId, more: boolean) => void
}) {
  const { items } = usePhotos()
  const { writing, errors, facts, currentFactsKey, setupComplete } = useCaptions()
  const previews = useMemo(
    () => Object.fromEntries(items.flatMap((i) => (i.status === 'ready' ? [[i.id, i.previewUrl]] : []))) as Record<string, string>,
    [items],
  )
  const busy = Boolean(writing[group.id])
  const error = errors[group.id]
  const factsChanged = captions && captions.factsKey !== currentFactsKey
  const photosChanged = captions && !sameSet(captions.photoIds, group.photoIds)
  const shown = group.photoIds.slice(0, 6)
  const n = group.photoIds.length

  return (
    <section aria-labelledby={`cap-${group.id}`} data-group-id={group.id} className="rounded-xl border border-ink-700 bg-ink-850">
      <header className="flex flex-col gap-3 px-4 pt-4 pb-3 sm:flex-row sm:items-center sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <h2 id={`cap-${group.id}`} className="font-display text-[15px] font-semibold tracking-tight">
            {group.label}
          </h2>
          <Badge>
            {n} {n === 1 ? 'photo' : 'photos'}
          </Badge>
        </div>
        <ul className="flex gap-1.5" aria-label={`${group.label} photos`}>
          {shown.map((id) =>
            previews[id] ? (
              <li key={id}>
                <img src={previews[id]} alt="" className="size-10 rounded-md border border-ink-700 object-cover sm:size-11" />
              </li>
            ) : null,
          )}
          {n > shown.length && (
            <li className="grid size-10 place-items-center rounded-md border border-ink-700 bg-ink-800 text-[11px] text-ink-400 sm:size-11">
              +{n - shown.length}
            </li>
          )}
        </ul>
      </header>

      <div className="flex flex-col gap-3 px-4 pb-4 sm:px-5">
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-bad">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
          </p>
        )}
        {(factsChanged || photosChanged) && (
          <p className="flex items-start gap-2 rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 text-[12.5px] text-ink-300">
            <Info className="mt-0.5 size-4 shrink-0 text-volt" aria-hidden />
            <span>
              {factsChanged
                ? 'Your game details changed after these captions were written. Check them, or write new options.'
                : 'Photos in this group changed after these captions were written.'}
            </span>
          </p>
        )}

        {!captions ? (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-ink-600 px-4 py-4 sm:flex-row sm:items-center">
            <p className="flex-1 text-[13px] text-ink-400">No captions for this group yet.</p>
            <Button size="sm" variant="primary" onClick={() => onWrite(group.id, false)} disabled={busy || !setupComplete}>
              {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}
              {busy ? 'Writing…' : 'Write captions'}
            </Button>
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label={`${group.label} caption options`}>
              {captions.options.map((o) => (
                <OptionCard key={o.id} groupId={group.id} option={o} selected={captions.selectedId === o.id} facts={facts} />
              ))}
            </ul>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] text-ink-500">
                {captions.selectedId ? 'Your pick is kept when you ask for new options.' : 'Pick a caption to use for this group.'}
              </p>
              <Button size="sm" variant="ghost" onClick={() => onWrite(group.id, true)} disabled={busy || !setupComplete} className="-ml-3 self-start sm:ml-0">
                {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
                {busy ? 'Writing…' : captions.selectedId ? `New options (keeps your pick, up to ${MAX_OPTIONS})` : 'New options'}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export function CaptionsPage() {
  const { loaded, groups, photoGroups, facts, setupComplete, writing, saveStatus, write, writeMissing } = useCaptions()
  const { status: aiStatus, consent, model } = useAi()
  const live = aiStatus === 'live'
  /** A request waiting for consent: one group, or every group without captions. */
  const [pendingConsent, setPendingConsent] = useState<{ groupId: CategoryId | null; more: boolean } | null>(null)

  if (!loaded) return <div className="h-40 animate-pulse rounded-xl border border-ink-700 bg-ink-850" />

  const missing = photoGroups.filter((g) => !groups[g.id])
  const picked = photoGroups.filter((g) => groups[g.id]?.selectedId).length
  const anyWriting = Object.values(writing).some(Boolean)

  const request = (groupId: CategoryId | null, more: boolean) => {
    if (live && !consent) {
      setPendingConsent({ groupId, more })
      return
    }
    if (groupId) void write(groupId, { more })
    else void writeMissing()
  }

  const header = (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="eyebrow">Captions</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight sm:text-[28px]">Write captions</h1>
        <p className="mt-1.5 text-sm text-ink-400">
          {photoGroups.length > 0
            ? `${picked} of ${photoGroups.length} ${photoGroups.length === 1 ? 'group has' : 'groups have'} a caption picked`
            : 'Caption options for each photo group, from your game details.'}
        </p>
      </div>
      {photoGroups.length > 0 && (
        <p className="text-[12px] text-ink-500" role="status" aria-live="polite">
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Couldn’t save on this device' : saveStatus === 'saved' ? 'Saved on this device' : ''}
        </p>
      )}
    </div>
  )

  if (!setupComplete) {
    return (
      <div>
        {header}
        <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-700 bg-ink-850 p-6 sm:p-8">
          <MessageSquareText className="size-6 text-volt" aria-hidden />
          <div>
            <h2 className="font-display text-lg font-semibold">Finish Game Setup first</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-400">
              Captions use only the game details you enter, so the required ones (sport, teams, date, platform, and the score once the
              game has started) are needed first.
            </p>
          </div>
          <ButtonLink to="/setup" variant="primary">
            Go to Game Setup <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    )
  }

  if (photoGroups.length === 0) {
    return (
      <div>
        {header}
        <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-700 bg-ink-850 p-6 sm:p-8">
          <MessageSquareText className="size-6 text-volt" aria-hidden />
          <div>
            <h2 className="font-display text-lg font-semibold">No photo groups yet</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-400">Upload and organize the game’s photos, then come back to write captions for each group.</p>
          </div>
          <ButtonLink to="/organize" variant="primary">
            Go to Organize <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    )
  }

  const est = estimateCaptions(model, Math.max(1, missing.length))

  return (
    <div>
      {header}
      <div className="flex flex-col gap-5">
        {!live && <DemoBanner />}
        <FactsSummary facts={facts} />

        {missing.length > 0 && (
          <div className="flex flex-col gap-3 rounded-lg border border-ink-600 bg-ink-850 px-4 py-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-[13px] text-ink-300">
              {missing.length === photoGroups.length
                ? `Write caption options for ${missing.length === 1 ? 'your photo group' : `all ${missing.length} photo groups`}.`
                : `${missing.length === 1 ? '1 group has' : `${missing.length} groups have`} no captions yet.`}
              {live && ` About ${formatUsd(est.typicalUsd)} with AI.`}
            </p>
            <Button size="sm" variant="primary" onClick={() => request(null, false)} disabled={anyWriting}>
              {anyWriting ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}
              {anyWriting ? 'Writing…' : missing.length === photoGroups.length ? 'Write all captions' : 'Write the rest'}
            </Button>
          </div>
        )}

        {photoGroups.map((g) => (
          <GroupCaptionsSection key={g.id} group={g} captions={groups[g.id]} onWrite={request} />
        ))}

        <div className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-ink-400">
            Captions, your edits and your picks are saved on this device. Anything flagged “Verify before posting” isn’t in your game
            details. Check it before you post.
          </p>
          <div className="flex flex-col items-stretch gap-1 sm:items-end">
            <Button disabled title="The final workspace arrives in the next stage">
              Next: Build posts <ArrowRight className="size-4" aria-hidden />
            </Button>
            <p className="text-[12px] text-ink-500">The post workspace is coming soon.</p>
          </div>
        </div>
      </div>

      <CaptionsConsentDialog
        open={pendingConsent !== null}
        groups={pendingConsent?.groupId ? 1 : Math.max(1, missing.length)}
        onCancel={() => setPendingConsent(null)}
        onConfirm={() => {
          const p = pendingConsent
          setPendingConsent(null)
          if (!p) return
          if (p.groupId) void write(p.groupId, { more: p.more })
          else void writeMissing()
        }}
      />
    </div>
  )
}
