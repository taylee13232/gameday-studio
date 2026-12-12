import { AlertTriangle, Loader2, X } from 'lucide-react'
import type { PhotoItem } from '../../state/PhotosContext.tsx'
import { cx } from '../styles.ts'

export function PhotoGrid({
  items,
  onOpen,
  onRemove,
}: {
  items: PhotoItem[]
  onOpen: (id: string) => void
  onRemove: (id: string) => void
}) {
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 xl:grid-cols-5" aria-label="Uploaded photos">
      {items.map((item) => (
        <li key={item.id} className="group relative">
          <div
            className={cx(
              'relative aspect-[4/3] overflow-hidden rounded-lg border bg-ink-800',
              item.status === 'error' ? 'border-bad/40' : 'border-ink-700',
            )}
          >
            {item.status === 'ready' && (
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className="block size-full focus-visible:outline-offset-[-2px]"
                aria-label={`View ${item.name}`}
              >
                <img
                  src={item.previewUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </button>
            )}
            {item.status === 'processing' && (
              <div className="grid size-full place-items-center text-ink-400" role="status">
                <span className="flex flex-col items-center gap-2 text-[12px]">
                  <Loader2 className="size-5 animate-spin" aria-hidden />
                  Processing…
                </span>
              </div>
            )}
            {item.status === 'error' && (
              <div className="flex size-full flex-col items-center justify-center gap-1.5 p-3 text-center" role="alert">
                <AlertTriangle className="size-5 text-bad" aria-hidden />
                <span className="line-clamp-4 text-[11px] leading-snug text-ink-300">{item.error}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => onRemove(item.id)}
              aria-label={`Remove ${item.name}`}
              title="Remove"
              className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-ink-950/80 text-ink-100 backdrop-blur-sm transition-opacity hover:bg-bad focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
          <p className="mt-1.5 truncate px-0.5 text-[11px] text-ink-400" title={item.name}>
            {item.name}
          </p>
        </li>
      ))}
    </ul>
  )
}
