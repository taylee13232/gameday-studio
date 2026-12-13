// Full-size viewer for checking a photo. Shows the ORIGINAL file from this
// device (highest quality); arrow keys move between photos, Esc closes.
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Trash2, X } from 'lucide-react'
import type { PhotoMeta } from '../../state/PhotosContext.tsx'
import { formatBytes } from '../../lib/photos/rules.ts'

export function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
  onRemove,
  getOriginal,
}: {
  photos: PhotoMeta[]
  index: number
  onIndex: (i: number) => void
  onClose: () => void
  onRemove: (id: string) => void
  getOriginal: (id: string) => Promise<Blob | undefined>
}) {
  const photo = photos[index]
  const [url, setUrl] = useState<{ id: string; src: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)

  // Load the original for the current photo.
  useEffect(() => {
    if (!photo) return
    let stop = false
    let objectUrl: string | null = null
    getOriginal(photo.id)
      .then((blob) => {
        if (stop) return
        if (!blob) throw new Error('missing')
        objectUrl = URL.createObjectURL(blob)
        setUrl({ id: photo.id, src: objectUrl })
      })
      .catch(() => !stop && setFailed(photo.id))
    return () => {
      stop = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [photo, getOriginal])

  // Keyboard: arrows to navigate, Esc to close. Focus the close button on open.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
      previouslyFocused?.focus()
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [index, photos.length, onIndex, onClose])

  if (!photo) return null
  const src = url?.id === photo.id ? url.src : null
  const isFailed = failed === photo.id

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-black/95">
      <div className="flex items-center gap-3 border-b border-ink-700 bg-ink-900 px-4 py-3 text-ink-100">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-sm font-medium">
            {photo.name}
          </h2>
          <p className="text-[12px] text-ink-400">
            {index + 1} of {photos.length} · {photo.width} × {photo.height} · {formatBytes(photo.size)} · original on this device
          </p>
        </div>
        <button
          type="button"
          onClick={() => onRemove(photo.id)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-300 hover:bg-bad/15 hover:text-bad"
        >
          <Trash2 className="size-3.5" aria-hidden /> Remove
        </button>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          className="grid size-9 place-items-center rounded-lg text-ink-300 hover:bg-ink-800 hover:text-ink-100"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center p-2 sm:p-6">
        {src ? (
          <img src={src} alt={photo.name} className="max-h-full max-w-full object-contain" />
        ) : isFailed ? (
          <p className="text-sm text-white/85">This photo’s original couldn’t be loaded.</p>
        ) : (
          <Loader2 className="size-6 animate-spin text-white/85" aria-label="Loading photo" />
        )}

        {index > 0 && (
          <button
            type="button"
            onClick={() => onIndex(index - 1)}
            aria-label="Previous photo"
            className="absolute top-1/2 left-2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink-100 shadow hover:bg-white sm:left-4"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </button>
        )}
        {index < photos.length - 1 && (
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            aria-label="Next photo"
            className="absolute top-1/2 right-2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink-100 shadow hover:bg-white sm:right-4"
          >
            <ChevronRight className="size-5" aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
}
