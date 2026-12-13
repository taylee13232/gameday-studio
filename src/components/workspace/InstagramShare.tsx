// Helps move a prepared post into Instagram by hand. GameDay Studio can't post
// to Instagram (that needs an account connection we don't have and don't want);
// it copies the caption and hands the photos to the phone's share sheet or
// saves them, and the user publishes in the Instagram app.
import { useEffect, useId, useRef, useState } from 'react'
import { Check, ClipboardCopy, Download, Loader2, Share2, X } from 'lucide-react'
import { downloadBlob } from '../../lib/download.ts'
import { photoKey } from '../../lib/photos/storageKeys.ts'
import { kvGetMany } from '../../lib/storage/db.ts'
import { exportPhotoName } from '../../lib/workspace.ts'
import type { PhotoVersion } from '../../lib/workspace.ts'
import type { PhotoMeta } from '../../state/PhotosContext.tsx'
import { Button } from '../ui.tsx'

export type CopyState = 'ok' | 'fail' | null

/** Photo files for one post, named and numbered in post order. */
async function postFiles(metas: PhotoMeta[], version: PhotoVersion): Promise<File[]> {
  const blobs = await kvGetMany<Blob>(metas.map((m) => photoKey(m.id, version === 'original' ? 'original' : 'analysis')))
  const missing = blobs.filter((b) => !(b instanceof Blob)).length
  if (missing) throw new Error(`${missing === 1 ? '1 photo' : `${missing} photos`} couldn’t be read from this device. Try reloading the page.`)
  return metas.map((m, i) => {
    const blob = blobs[i]!
    const type = version === 'copy' ? 'image/jpeg' : blob.type || m.type || 'image/jpeg'
    return new File([blob], exportPhotoName(i, m.name, version), { type })
  })
}

function canShareFiles(files: File[]): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files })
  } catch {
    return false
  }
}

export function InstagramShareDialog({
  label,
  caption,
  metas,
  previews,
  version,
  copied,
  onCopy,
  onClose,
}: {
  label: string
  caption: string
  metas: PhotoMeta[]
  previews: Record<string, string>
  version: PhotoVersion
  copied: CopyState
  onCopy: () => void
  onClose: () => void
}) {
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const [files, setFiles] = useState<File[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  // Load the files up front, so "Share photos" can open the share sheet straight
  // from the tap (browsers refuse to share after a slow wait).
  useEffect(() => {
    let stop = false
    postFiles(metas, version)
      .then((f) => !stop && setFiles(f))
      .catch((e: unknown) => !stop && setError(e instanceof Error ? e.message : 'Couldn’t load the photos.'))
    return () => {
      stop = true
    }
  }, [metas, version])

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previouslyFocused?.focus()
    }
  }, [onClose])

  const shareable = files !== null && canShareFiles(files)

  const share = async () => {
    if (!files) return
    setError(null)
    try {
      await navigator.share({ files })
      setStatus('Photos shared. Paste the caption in Instagram.')
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return // the user closed the share sheet
      setError('This browser couldn’t share the photos. Use “Save all photos” instead.')
    }
  }

  const saveAll = async () => {
    if (!files) return
    for (const f of files) {
      downloadBlob(f, f.name)
      // A short pause keeps browsers from dropping back-to-back downloads.
      await new Promise((r) => setTimeout(r, 400))
    }
    setStatus(`Saved ${files.length === 1 ? '1 photo' : `${files.length} photos`}. Check your Downloads or Files.`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-100/45 p-4 backdrop-blur-sm sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl border border-ink-600 bg-ink-850 p-5 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <h2 id={titleId} className="flex-1 font-display text-base font-semibold">
            Share “{label}” to Instagram
          </h2>
          <Button ref={closeRef} size="sm" variant="ghost" className="!px-2" aria-label="Close" onClick={onClose}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-400">
          GameDay Studio can’t post to Instagram for you. It gets the caption and photos ready, and you publish the post yourself in the
          Instagram app.
        </p>

        <ol className="mt-4 flex flex-col gap-4 text-[13px] text-ink-300">
          <li className="flex flex-col gap-2">
            <p className="font-semibold text-ink-100">1. Caption</p>
            <p role="status" className={copied === 'fail' ? 'text-bad' : copied === 'ok' ? 'text-ok' : ''}>
              {copied === 'ok' ? (
                <>
                  <Check className="mr-1 inline size-3.5" aria-hidden />
                  Caption copied. You’ll paste it in Instagram.
                </>
              ) : copied === 'fail' ? (
                'Couldn’t copy automatically. Select the caption on the post and copy it yourself.'
              ) : (
                'Copy the caption so you can paste it in Instagram.'
              )}
            </p>
            <div>
              <Button size="sm" variant="secondary" onClick={onCopy} disabled={!caption.trim()}>
                <ClipboardCopy className="size-3.5" aria-hidden /> {copied === 'ok' ? 'Copy again' : 'Copy caption'}
              </Button>
            </div>
          </li>

          <li className="flex flex-col gap-2">
            <p className="font-semibold text-ink-100">
              2. Photos ({metas.length}, in post order)
            </p>
            {files === null && !error ? (
              <p className="flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Getting the photos ready…
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {shareable && (
                    <Button size="sm" variant="primary" onClick={() => void share()}>
                      <Share2 className="size-3.5" aria-hidden /> Share photos
                    </Button>
                  )}
                  <Button size="sm" variant={shareable ? 'secondary' : 'primary'} onClick={() => void saveAll()} disabled={!files}>
                    <Download className="size-3.5" aria-hidden /> Save all photos
                  </Button>
                </div>
                <p className="text-[12px] text-ink-500">
                  {shareable
                    ? 'On a phone, “Share photos” opens the share menu: pick Instagram, or save them to your photos first.'
                    : 'This browser can’t hand photos to other apps, so save them, then move them to the phone you post from (or use the ZIP).'}
                </p>
                {files && (
                  <ul className="flex flex-col gap-1.5" aria-label="Photos in this post">
                    {files.map((f, i) => (
                      <li key={f.name} className="flex items-center gap-2.5 rounded-lg border border-ink-700 bg-ink-900 p-1.5">
                        {previews[metas[i].id] ? (
                          <img src={previews[metas[i].id]} alt="" className="size-10 shrink-0 rounded object-cover" />
                        ) : (
                          <span className="size-10 shrink-0 rounded bg-ink-800" />
                        )}
                        <span className="min-w-0 flex-1 truncate text-[12px]">{f.name}</span>
                        <Button size="sm" variant="ghost" onClick={() => downloadBlob(f, f.name)} aria-label={`Save ${f.name}`}>
                          <Download className="size-3.5" aria-hidden /> Save
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </li>

          <li className="flex flex-col gap-1">
            <p className="font-semibold text-ink-100">3. Publish in Instagram</p>
            <p>Start a new post, choose the photos in the same order, paste the caption, check everything, then share it.</p>
          </li>
        </ol>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-bad">
            {error}
          </p>
        )}
        <p className="sr-only" role="status" aria-live="polite">
          {status}
        </p>
        {status && <p className="mt-3 text-[12px] text-ink-400">{status}</p>}

        <div className="mt-5 flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  )
}
