import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { ImagePlus, Upload } from 'lucide-react'
import { ACCEPT_ATTR, MAX_FILE_BYTES, MAX_PHOTOS } from '../../lib/photos/rules.ts'
import { cx } from '../styles.ts'
import { Button } from '../ui.tsx'

/** Drag-and-drop area plus a file picker. Large when empty, compact once photos exist. */
export function Dropzone({ onFiles, compact, disabled }: { onFiles: (files: File[]) => void; compact: boolean; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const depth = useRef(0)

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    depth.current = 0
    setOver(false)
    if (disabled) return
    const files = Array.from(e.dataTransfer.files)
    if (files.length) onFiles(files)
  }

  return (
    <div
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current += 1
        setOver(true)
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDrop={onDrop}
      data-testid="dropzone"
      className={cx(
        'relative rounded-xl border-2 border-dashed transition-colors',
        over ? 'border-volt bg-volt/[0.06]' : 'border-ink-600 bg-ink-850 hover:border-ink-500',
        disabled && 'opacity-60',
      )}
    >
      <input
        ref={inputRef}
        id="photo-input"
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = '' // allow choosing the same files again later
          if (files.length) onFiles(files)
        }}
      />
      {compact ? (
        <div className="flex flex-col items-start gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
          <Upload className="hidden size-4 text-ink-400 sm:block" aria-hidden />
          <p className="flex-1 text-[13px] text-ink-400">
            <span className="text-ink-300">Drag more photos here</span> or add them from your device.
          </p>
          <Button size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
            <ImagePlus className="size-3.5" aria-hidden /> Add photos
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 px-6 py-14 text-center sm:py-20">
          <span className="grid size-14 place-items-center rounded-2xl border border-ink-600 bg-ink-800">
            <ImagePlus className="size-6 text-volt" aria-hidden />
          </span>
          <div>
            <p className="font-display text-lg font-semibold tracking-tight">Drag game photos here</p>
            <p className="mt-1 text-sm text-ink-400">or choose them from your device. You can select many at once.</p>
          </div>
          <Button variant="primary" disabled={disabled} onClick={() => inputRef.current?.click()}>
            <ImagePlus className="size-4" aria-hidden /> Choose photos
          </Button>
          <p className="text-[12px] text-ink-500">
            JPEG, PNG, WebP or HEIC · up to {MAX_FILE_BYTES / 1024 / 1024} MB each · up to {MAX_PHOTOS} photos per game
          </p>
        </div>
      )}
      {over && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl bg-ink-950/70 text-sm font-semibold text-volt">
          Drop to add photos
        </div>
      )}
    </div>
  )
}
