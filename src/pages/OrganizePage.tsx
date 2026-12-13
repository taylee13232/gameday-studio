import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import { AlertTriangle, ArrowRight, Check, Cpu, FlaskConical, Images, Loader2, RotateCcw, Sparkles, Square, Undo2 } from 'lucide-react'
import { CATEGORIES, SETTING_LABELS, SHOT_LABELS } from '../../shared/analysis.ts'
import type { PhotoAnalysis } from '../../shared/analysis.ts'
import { AiCostPanel, AnalyzeConfirmDialog } from '../components/ai/AiPanels.tsx'
import { DemoOption, OnDeviceOption, useDeviceNotice } from '../components/ai/DevicePanel.tsx'
import { Lightbox } from '../components/photos/Lightbox.tsx'
import { cx } from '../components/styles.ts'
import { Badge, Button, ButtonLink, ConfirmDialog, Select } from '../components/ui.tsx'
import { deviceSupported } from '../lib/device/deviceClassifier.ts'
import type { PhotoGroup } from '../lib/grouping/strategy.ts'
import { useAi } from '../state/AiContext.tsx'
import { useOrganize } from '../state/OrganizeContext.tsx'
import type { AnalyzeProgress, AnalyzeScope, Engine } from '../state/OrganizeContext.tsx'
import { usePhotos } from '../state/PhotosContext.tsx'
import type { PhotoMeta } from '../state/PhotosContext.tsx'

function DemoBanner() {
  return (
    <div role="note" className="flex gap-3 rounded-xl border border-warn/40 bg-warn/[0.08] p-4">
      <FlaskConical className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
      <div className="text-[13px] leading-relaxed">
        <p className="font-semibold tracking-wide text-warn">DEMO MODE: results are not AI-generated</p>
        <p className="mt-1 text-ink-300">
          No AI service is connected, so photos are placed into groups by a placeholder rule that doesn’t look at them. This
          lets you test organizing. No photos were sent anywhere: the server received only photo IDs and sizes.
        </p>
      </div>
    </div>
  )
}

function DeviceBanner({ count }: { count: number }) {
  return (
    <div role="note" className="flex gap-3 rounded-xl border border-sky-deep/30 bg-sky/30 p-4">
      <Cpu className="mt-0.5 size-5 shrink-0 text-sky-deep" aria-hidden />
      <div className="text-[13px] leading-relaxed">
        <p className="font-semibold tracking-wide text-sky-deep">ON-DEVICE AI (experimental)</p>
        <p className="mt-1 text-ink-300">
          {count === 1 ? '1 photo was' : `${count} photos were`} sorted by a small AI model running in this browser. The photos weren’t
          uploaded. It’s right most of the time but not always, so check each group and move any photo that doesn’t fit.
        </p>
      </div>
    </div>
  )
}

function attributeLine(a: PhotoAnalysis | undefined): string {
  if (!a) return ''
  const shot = SHOT_LABELS[a.attributes.shotType] ?? ''
  if (a.source === 'ai' && a.attributes.action) return `${a.attributes.action} · ${shot.toLowerCase()}`
  return `${shot} · ${SETTING_LABELS[a.attributes.setting] ?? ''}`
}

function ProgressBar({ progress, live, onStop }: { progress: AnalyzeProgress; live: boolean; onStop: () => void }) {
  const { done, total, engine, download } = progress
  const device = engine === 'device'
  const pct = download
    ? download.totalBytes
      ? Math.round((download.loadedBytes / download.totalBytes) * 100)
      : 0
    : total
      ? Math.round((done / total) * 100)
      : 0
  const mb = (b: number) => (b / 1024 / 1024).toFixed(0)
  const label = download
    ? download.totalBytes
      ? `Downloading the on-device AI model (one time): ${mb(download.loadedBytes)} of ${mb(download.totalBytes)} MB`
      : 'Getting the on-device AI model ready…'
    : `${device ? 'Analyzing on this device' : live ? 'Analyzing with AI' : 'Organizing'}: ${done} of ${total} photos`
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-ink-600 bg-ink-850 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex-1">
        <p className="flex items-center gap-2 text-[13px] text-ink-200" role="status">
          <Loader2 className="size-3.5 animate-spin text-volt" aria-hidden />
          {label}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-700" aria-hidden>
          <div className="h-full rounded-full bg-volt transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {(live || device) && (
        <Button size="sm" variant="ghost" onClick={onStop}>
          <Square className="size-3.5" aria-hidden /> Stop
        </Button>
      )}
    </div>
  )
}

interface CardProps {
  meta: PhotoMeta
  previewUrl: string
  analysis?: PhotoAnalysis
  moved: boolean
  selected: boolean
  onToggle: () => void
  onOpen: () => void
}

function PhotoCard({ meta, previewUrl, analysis, moved, selected, onToggle, onOpen }: CardProps) {
  // Drag is for mouse and touch. Keyboard and screen-reader users select photos and use the Move toolbar.
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: meta.id })
  return (
    <li
      ref={setNodeRef}
      className={cx('group relative touch-manipulation', isDragging && 'opacity-30')}
      data-photo-id={meta.id}
    >
      <div
        className={cx(
          'relative aspect-[4/3] cursor-grab overflow-hidden rounded-lg border bg-ink-800 active:cursor-grabbing',
          selected ? 'border-sky-deep ring-2 ring-sky' : 'border-ink-700',
        )}
        {...listeners}
      >
        <img src={previewUrl} alt="" draggable={false} className="size-full object-cover" />
        <label
          className={cx(
            'absolute top-1.5 left-1.5 grid size-7 cursor-pointer place-items-center rounded-md border backdrop-blur-sm transition-opacity',
            selected ? 'border-sky-deep bg-sky-deep text-white' : 'border-ink-500 bg-white/85 text-transparent',
            'sm:opacity-0 sm:group-hover:opacity-100 has-[:focus-visible]:opacity-100 [@media(hover:none)]:opacity-100',
            selected && 'sm:opacity-100',
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <input type="checkbox" className="sr-only" checked={selected} onChange={onToggle} aria-label={`Select ${meta.name}`} />
          <Check className="size-4" aria-hidden />
        </label>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={onOpen}
          aria-label={`View ${meta.name}`}
          className="absolute right-1.5 bottom-1.5 rounded-md bg-ink-950/75 px-2 py-1 text-[11px] font-medium text-ink-100 backdrop-blur-sm transition-opacity hover:bg-ink-800 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        >
          View
        </button>
        {moved && (
          <span className="absolute top-1.5 right-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-volt backdrop-blur-sm">
            Moved
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate px-0.5 text-[11px] text-ink-400" title={analysis?.description}>
        {attributeLine(analysis) || meta.name}
      </p>
    </li>
  )
}

function GroupSection({
  group,
  dragging,
  children,
}: {
  group: PhotoGroup
  dragging: boolean
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: group.id })
  const empty = group.photoIds.length === 0
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={`group-${group.id}`}
      data-group-id={group.id}
      className={cx(
        'rounded-xl border bg-ink-850 transition-colors',
        isOver ? 'border-sky-deep bg-sky/25' : dragging ? 'border-ink-600 border-dashed' : 'border-ink-700',
      )}
    >
      <header className="flex items-center gap-3 px-4 pt-4 pb-3 sm:px-5">
        <h2 id={`group-${group.id}`} className="font-display text-[15px] font-semibold tracking-tight">
          {group.label}
        </h2>
        <Badge>{group.photoIds.length}</Badge>
        <p className="hidden truncate text-[12px] text-ink-500 md:block">{group.description}</p>
      </header>
      <div className="px-4 pb-4 sm:px-5">
        {empty ? (
          <p className={cx('rounded-lg border border-dashed px-4 py-5 text-center text-[12px]', dragging ? 'border-sky-deep/50 text-ink-300' : 'border-ink-700 text-ink-500')}>
            {dragging ? 'Drop here' : 'No photos in this group'}
          </p>
        ) : (
          children
        )}
      </div>
    </section>
  )
}

export function OrganizePage() {
  const { items } = usePhotos()
  const {
    loaded,
    groups,
    unanalyzed,
    demoCount,
    aiCount,
    deviceCount,
    deviceFailed,
    analyses,
    overrides,
    photosById,
    analyzing,
    progress,
    error,
    targetsFor,
    analyze,
    cancelAnalyze,
    movePhotos,
    undoMoves,
  } = useOrganize()
  const { status: aiStatus } = useAi()
  const live = aiStatus === 'live'
  const [confirmAi, setConfirmAi] = useState<AnalyzeScope | null>(null)
  const { getOriginal, removePhoto } = usePhotos()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [activeId, setActiveId] = useState<string | null>(null)
  const [viewer, setViewer] = useState<{ ids: string[]; index: number } | null>(null)
  const [confirmRerun, setConfirmRerun] = useState<Engine | null>(null)
  const notice = useDeviceNotice()
  const deviceOk = deviceSupported()
  const [moveTarget, setMoveTarget] = useState('')
  const [announcement, setAnnouncement] = useState('')

  const previews = useMemo(() => Object.fromEntries(items.flatMap((i) => (i.status === 'ready' ? [[i.id, i.previewUrl]] : []))), [items])
  const totalPhotos = Object.keys(photosById).length
  const organizedCount = groups.reduce((n, g) => n + g.photoIds.length, 0)
  const movedCount = Object.keys(overrides).filter((id) => photosById[id]).length
  const groupLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )

  const doMove = useCallback(
    (ids: string[], groupId: string) => {
      movePhotos(ids, groupId)
      setAnnouncement(`Moved ${ids.length === 1 ? '1 photo' : `${ids.length} photos`} to ${groupLabel(groupId)}.`)
    },
    [movePhotos],
  )

  /** AI runs need a confirmation (and consent the first time); demo runs start right away. */
  const run = (scope: AnalyzeScope) => {
    if (live) setConfirmAi(scope)
    else void analyze(scope)
  }
  /** On-device runs show the download notice the first time. */
  const runDevice = (scope: AnalyzeScope) => notice.start(targetsFor(scope, 'device').length, () => void analyze(scope, 'device'))
  /** "Re-run" repeats the method that sorted most photos. */
  const rerunEngine: Engine = deviceOk && deviceCount > 0 && deviceCount >= demoCount + aiCount ? 'device' : 'server'

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id))
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const target = e.over ? String(e.over.id) : null
    if (!target) return
    const id = String(e.active.id)
    // Dragging a selected photo moves the whole selection.
    const ids = selected.has(id) ? [...selected] : [id]
    const fromGroup = groups.find((g) => g.photoIds.includes(id))?.id
    if (ids.length === 1 && fromGroup === target) return
    doMove(ids, target)
    if (selected.has(id)) setSelected(new Set())
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  if (!loaded) {
    return <div className="h-40 animate-pulse rounded-xl border border-ink-700 bg-ink-850" />
  }

  const header = (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="eyebrow">Organize</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-volt sm:text-[28px]">Photo groups</h1>
        <p className="mt-1.5 text-sm text-ink-400">
          {organizedCount > 0
            ? `${organizedCount} photos in ${groups.filter((g) => g.photoIds.length).length} groups${movedCount ? ` · ${movedCount} moved by you` : ''}`
            : 'Group similar photos so captions can be written for each set.'}
        </p>
      </div>
      {organizedCount > 0 && (
        <div className="-ml-3 flex flex-wrap gap-1 sm:ml-0">
          {movedCount > 0 && (
            <Button size="sm" variant="ghost" onClick={undoMoves}>
              <Undo2 className="size-3.5" aria-hidden /> Undo my moves
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setConfirmRerun(rerunEngine)} disabled={analyzing}>
            <RotateCcw className="size-3.5" aria-hidden /> Re-run
          </Button>
        </div>
      )}
    </div>
  )

  if (totalPhotos === 0) {
    return (
      <div>
        {header}
        <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-700 bg-ink-850 p-6 sm:p-8">
          <Images className="size-6 text-volt" aria-hidden />
          <div>
            <h2 className="font-display text-lg font-semibold">No photos yet</h2>
            <p className="mt-1 text-sm text-ink-400">Upload the game’s photos first, then come back to organize them.</p>
          </div>
          <ButtonLink to="/upload" variant="primary">
            Go to Upload <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    )
  }

  const nothingYet = organizedCount === 0
  const showDemo = !live && demoCount > 0
  const devicePending = targetsFor('new', 'device').length
  const fallbackScope: AnalyzeScope = nothingYet ? 'all' : 'new'
  /** In AI mode, photos without AI results (new ones and demo placeholders). */
  const pending = live ? targetsFor('new') : unanalyzed
  const pendingDemo = live ? pending.filter((m) => analyses[m.id]?.source === 'demo').length : 0
  const allPhotos = Object.values(photosById)

  return (
    <div>
      {header}
      <div className="flex flex-col gap-5">
        {showDemo && <DemoBanner />}
        {deviceCount > 0 && <DeviceBanner count={deviceCount} />}

        {error && (
          <div className="flex flex-col gap-3 rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 sm:flex-row sm:items-center">
            <p role="alert" className="flex flex-1 items-start gap-2 text-[13px] text-bad">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
            </p>
            {deviceFailed && !analyzing && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => runDevice(fallbackScope)}>
                  <RotateCcw className="size-3.5" aria-hidden /> Try again
                </Button>
                <Button size="sm" variant="primary" onClick={() => run(fallbackScope)}>
                  {live ? (
                    <>
                      <Sparkles className="size-3.5" aria-hidden /> Organize with AI instead
                    </>
                  ) : (
                    <>
                      <FlaskConical className="size-3.5" aria-hidden /> Use Demo Mode instead
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        )}

        {progress && <ProgressBar progress={progress} live={live} onStop={cancelAnalyze} />}

        {nothingYet ? (
          <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-700 bg-ink-850 p-6 sm:p-8">
            <Sparkles className="size-6 text-volt" aria-hidden />
            <div>
              <h2 className="font-display text-lg font-semibold">Organize {totalPhotos} photos</h2>
              <p className="mt-1 max-w-xl text-sm text-ink-400">
                Photos are sorted into groups such as game action, celebrations and crowd atmosphere. Similar shots are
                placed side by side, and you can move any photo to a different group.
              </p>
            </div>
            <div className="flex w-full flex-col gap-3">
              {deviceOk ? (
                <OnDeviceOption
                  primary
                  label={analyzing && progress?.engine === 'device' ? 'Organizing…' : 'Organize on this device'}
                  busy={analyzing && progress?.engine === 'device'}
                  disabled={analyzing || !notice.ready}
                  onRun={() => runDevice('all')}
                />
              ) : (
                <p role="note" className="rounded-lg border border-ink-600 bg-ink-800 px-4 py-3 text-[13px] text-ink-300">
                  This browser can’t run on-device AI (it needs Web Workers and WebAssembly), so {live ? 'AI or Demo Mode' : 'only Demo Mode'} is
                  available here.
                </p>
              )}
              {live ? (
                <div className="flex flex-col gap-2 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:gap-4">
                  <p className="flex-1 text-[12.5px] leading-relaxed text-ink-400">
                    <span className="font-semibold text-ink-100">AI service</span> · Sends resized copies to the AI provider. You’ll see the
                    estimated cost and what is shared before anything is sent.
                  </p>
                  <Button variant={deviceOk ? 'secondary' : 'primary'} size={deviceOk ? 'sm' : 'md'} onClick={() => run('all')} disabled={analyzing}>
                    <Sparkles className="size-4" aria-hidden /> Organize with AI
                  </Button>
                </div>
              ) : (
                <DemoOption
                  primary={!deviceOk}
                  label={analyzing && progress?.engine === 'server' ? 'Organizing…' : 'Organize in Demo Mode'}
                  disabled={analyzing || aiStatus === 'checking'}
                  onRun={() => run('all')}
                />
              )}
            </div>
          </div>
        ) : (
          <>
            {pending.length > 0 && !analyzing && (
              <div className="flex flex-col gap-3 rounded-lg border border-ink-600 bg-ink-850 px-4 py-3 sm:flex-row sm:items-center">
                <p className="flex-1 text-[13px] text-ink-300">
                  {live
                    ? pendingDemo > 0
                      ? `${pending.length === 1 ? '1 photo is' : `${pending.length} photos are`} not organized with AI yet${pendingDemo === pending.length ? ' (they have demo placeholder groups)' : ''}.`
                      : `${pending.length === 1 ? '1 photo isn’t' : `${pending.length} photos aren’t`} organized yet.`
                    : `${pending.length === 1 ? '1 new photo isn’t' : `${pending.length} new photos aren’t`} organized yet.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {deviceOk && (
                    <Button size="sm" variant="primary" onClick={() => runDevice('new')} disabled={analyzing || !notice.ready}>
                      <Cpu className="size-3.5" aria-hidden /> Organize {devicePending} on this device
                    </Button>
                  )}
                  <Button size="sm" variant={deviceOk ? 'secondary' : 'primary'} onClick={() => run('new')} disabled={analyzing}>
                    {live ? 'Organize with AI' : deviceOk ? 'Use Demo Mode' : 'Organize new photos'}
                  </Button>
                </div>
              </div>
            )}

            {/* Toolbar + groups share a wrapper so the sticky toolbar stops at the last group. */}
            <div className="flex flex-col gap-5">
            {/* Selection toolbar: the keyboard- and touch-friendly way to move photos */}
            <div className="sticky top-14 z-20 -mx-1 flex flex-col gap-2 rounded-xl border border-ink-700 bg-ink-900/95 p-2.5 backdrop-blur-md sm:flex-row sm:items-center">
              <p className="px-1.5 text-[13px] text-ink-300">
                {selected.size > 0 ? (
                  <>
                    <span className="font-semibold text-ink-100">{selected.size}</span> selected
                  </>
                ) : (
                  'Drag photos between groups, or select photos to move them.'
                )}
              </p>
              {selected.size > 0 && (
                <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
                  <label htmlFor="move-target" className="sr-only">
                    Move selected photos to
                  </label>
                  <Select id="move-target" value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} className="h-8 w-auto min-w-44 text-[13px]">
                    <option value="" disabled>
                      Move to…
                    </option>
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!moveTarget}
                    onClick={() => {
                      doMove([...selected], moveTarget)
                      setSelected(new Set())
                      setMoveTarget('')
                    }}
                  >
                    Move
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                    Clear
                  </Button>
                </div>
              )}
            </div>

            <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
              <div className="flex flex-col gap-4">
                {groups.map((group) => (
                  <GroupSection key={group.id} group={group} dragging={activeId !== null}>
                    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6" aria-label={`${group.label} photos`}>
                      {group.photoIds.map((id, i) =>
                        photosById[id] && previews[id] ? (
                          <PhotoCard
                            key={id}
                            meta={photosById[id]}
                            previewUrl={previews[id]}
                            analysis={analyses[id]}
                            moved={Boolean(overrides[id])}
                            selected={selected.has(id)}
                            onToggle={() => toggle(id)}
                            onOpen={() => setViewer({ ids: group.photoIds, index: i })}
                          />
                        ) : null,
                      )}
                    </ul>
                  </GroupSection>
                ))}
              </div>
              <DragOverlay>
                {activeId && previews[activeId] ? (
                  <div className="relative w-40 rotate-2 overflow-hidden rounded-lg border-2 border-sky-deep shadow-2xl">
                    <img src={previews[activeId]} alt="" className="aspect-[4/3] w-full object-cover" />
                    {selected.has(activeId) && selected.size > 1 && (
                      <span className="absolute top-1.5 right-1.5 rounded-full bg-sky-deep px-2 py-0.5 text-[11px] font-bold text-white">{selected.size}</span>
                    )}
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] text-ink-400">Groups and your moves are saved on this device.</p>
              <div className="flex flex-col items-stretch gap-1 sm:items-end">
                <ButtonLink to="/captions" variant="primary">
                  Next: Write captions <ArrowRight className="size-4" aria-hidden />
                </ButtonLink>
              </div>
            </div>
          </>
        )}

        {!nothingYet && deviceOk && (
          <section aria-labelledby="method-heading" className="flex flex-col gap-3">
            <h2 id="method-heading" className="eyebrow">
              Organizing method
            </h2>
            <OnDeviceOption
              label={devicePending > 0 ? `Organize ${devicePending} on this device` : 'Re-run on this device'}
              disabled={analyzing || !notice.ready}
              onRun={() => (devicePending > 0 ? runDevice('new') : setConfirmRerun('device'))}
            />
            {!live && <DemoOption label="Re-run in Demo Mode" disabled={analyzing} onRun={() => setConfirmRerun('server')} />}
          </section>
        )}

        <AiCostPanel photos={allPhotos} />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {viewer && (
        <Lightbox
          photos={viewer.ids.flatMap((id) => (photosById[id] ? [photosById[id]] : []))}
          index={viewer.index}
          onIndex={(index) => setViewer((v) => (v ? { ...v, index } : v))}
          onClose={() => setViewer(null)}
          onRemove={(id) => {
            void removePhoto(id)
            setViewer(null)
          }}
          getOriginal={getOriginal}
        />
      )}

      <AnalyzeConfirmDialog
        open={confirmAi !== null}
        photos={confirmAi ? targetsFor(confirmAi) : []}
        onCancel={() => setConfirmAi(null)}
        onConfirm={() => {
          const scope = confirmAi
          setConfirmAi(null)
          if (scope) void analyze(scope)
        }}
      />

      <ConfirmDialog
        open={confirmRerun !== null}
        title="Re-run organization?"
        body={
          confirmRerun === 'device'
            ? 'All photos will be sorted again by the on-device AI in this browser. Photos you moved by hand stay where you put them.'
            : live
              ? 'All photos will be analyzed by AI again, which costs the same as the first time. You’ll see the estimate next. Photos you moved by hand stay where you put them.'
              : 'All photos will be placed in groups again by Demo Mode, which doesn’t look at the photos. Photos you moved by hand stay where you put them.'
        }
        confirmLabel={live && confirmRerun === 'server' ? 'Continue' : 'Re-run'}
        onCancel={() => setConfirmRerun(null)}
        onConfirm={() => {
          const engine = confirmRerun
          setConfirmRerun(null)
          if (engine === 'device') runDevice('all')
          else run('all')
        }}
      />

      {notice.dialog}
    </div>
  )
}
