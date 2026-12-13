import { useCallback, useMemo, useState } from 'react'
import { ArrowRight, HardDrive, ShieldCheck, Trash2, X } from 'lucide-react'
import { Dropzone } from '../components/photos/Dropzone.tsx'
import { Lightbox } from '../components/photos/Lightbox.tsx'
import { PhotoGrid } from '../components/photos/PhotoGrid.tsx'
import { Button, ButtonLink, ConfirmDialog } from '../components/ui.tsx'
import { MAX_PHOTOS, formatBytes } from '../lib/photos/rules.ts'
import { usePhotos } from '../state/PhotosContext.tsx'
import type { PhotoMeta } from '../state/PhotosContext.tsx'

function PrivacyNotice() {
  return (
    <div className="flex gap-3 rounded-xl border border-ink-700 bg-ink-850 p-4">
      <ShieldCheck className="mt-0.5 size-5 shrink-0 text-volt" aria-hidden />
      <div className="text-[13px] leading-relaxed text-ink-300">
        <p className="font-medium text-ink-100">Your photos stay on this device.</p>
        <p className="mt-1">
          Adding photos here doesn’t send them anywhere. GameDay Studio makes a smaller copy of each photo on your device
          and removes its hidden details, including GPS location. Demo mode and on-device AI never send photos anywhere.
          Only if you choose Claude AI, and agree first, are those smaller copies sent to Anthropic. GameDay Studio sorts
          photos by what is happening in them, not by who is in them, and it doesn’t try to identify anyone.
        </p>
      </div>
    </div>
  )
}

export function UploadPage() {
  const { loaded, items, readyCount, progress, rejected, loadError, usageBytes, addFiles, removePhoto, clearAll, dismissRejected, getOriginal } =
    usePhotos()
  const [viewer, setViewer] = useState<number | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [busy, setBusy] = useState(false)

  const ready = useMemo(() => items.flatMap((i) => (i.status === 'ready' ? [i.meta] : [])), [items])
  const totalOriginal = useMemo(() => ready.reduce((sum, m: PhotoMeta) => sum + m.size, 0), [ready])
  const hasItems = items.length > 0

  const openViewer = useCallback((id: string) => setViewer(ready.findIndex((m) => m.id === id)), [ready])
  const closeViewer = useCallback(() => setViewer(null), [])
  const removeFromViewer = useCallback(
    (id: string) => {
      const i = ready.findIndex((m) => m.id === id)
      void removePhoto(id)
      if (ready.length <= 1) setViewer(null)
      else setViewer(Math.min(i, ready.length - 2))
    },
    [ready, removePhoto],
  )

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Upload</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-volt sm:text-[28px]">Game photos</h1>
          <p className="mt-1.5 text-sm text-ink-400" aria-live="polite">
            {loaded
              ? readyCount === 0
                ? 'Add the photos you want to organize and caption.'
                : `${readyCount} of ${MAX_PHOTOS} photos · ${formatBytes(totalOriginal)} of originals`
              : 'Loading saved photos…'}
          </p>
        </div>
        {readyCount > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmClear(true)} className="-ml-3 self-start sm:ml-0 sm:self-auto">
            <Trash2 className="size-3.5" aria-hidden /> Remove all
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-5">
        <PrivacyNotice />

        {loadError && (
          <p role="alert" className="rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 text-[13px] text-bad">
            Saved photos couldn’t be loaded: {loadError}
          </p>
        )}

        <Dropzone onFiles={addFiles} compact={hasItems} disabled={!loaded} />

        {progress && (
          <div role="status" aria-live="polite" className="rounded-lg border border-ink-700 bg-ink-850 px-4 py-3">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-ink-300">
                Preparing photos on your device… {progress.done} of {progress.total}
              </span>
              <span className="text-[12px] text-ink-500">Keep this page open</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-700">
              <div
                className="h-full rounded-full bg-volt transition-[width] duration-300"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {rejected.length > 0 && (
          <div role="alert" className="rounded-lg border border-warn/30 bg-warn/[0.07] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[13px] font-medium text-warn">
                {rejected.length === 1 ? '1 file wasn’t added' : `${rejected.length} files weren’t added`}
              </p>
              <button type="button" onClick={dismissRejected} aria-label="Dismiss" className="text-ink-400 hover:text-ink-100">
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <ul className="mt-1.5 space-y-0.5 text-[12px] text-ink-300">
              {rejected.slice(0, 8).map((r, i) => (
                <li key={`${r.name}-${i}`}>
                  <span className="text-ink-100">{r.name}</span>: {r.reason}
                </li>
              ))}
              {rejected.length > 8 && <li>…and {rejected.length - 8} more.</li>}
            </ul>
          </div>
        )}

        {hasItems && <PhotoGrid items={items} onOpen={openViewer} onRemove={(id) => void removePhoto(id)} />}

        <div className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="inline-flex items-center gap-1.5 text-[12px] text-ink-400">
            <HardDrive className="size-3.5" aria-hidden />
            {usageBytes !== null ? `GameDay Studio is using ${formatBytes(usageBytes)} on this device` : 'Saved on this device'}
          </p>
          <div className="flex flex-col items-stretch gap-1 sm:items-end">
            {readyCount > 0 ? (
              <ButtonLink to="/organize" variant="primary">
                Next: Organize photos <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
            ) : (
              <Button disabled>
                Next: Organize photos <ArrowRight className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </div>

      {viewer !== null && ready[viewer] && (
        <Lightbox photos={ready} index={viewer} onIndex={setViewer} onClose={closeViewer} onRemove={removeFromViewer} getOriginal={getOriginal} />
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Remove all photos?"
        body="This removes every photo from GameDay Studio on this device. The original files elsewhere on your device aren’t affected."
        confirmLabel="Remove all"
        busy={busy}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          setBusy(true)
          void clearAll().finally(() => {
            setBusy(false)
            setConfirmClear(false)
          })
        }}
      />
    </div>
  )
}
