import { useCallback, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardCopy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Plus,
  Send,
  Share2,
  Star,
  X,
} from 'lucide-react'
import type { CategoryId } from '../../shared/analysis.ts'
import { CaptionChecks } from '../components/captions/CaptionChecks.tsx'
import { cx } from '../components/styles.ts'
import { InstagramShareDialog } from '../components/workspace/InstagramShare.tsx'
import { Badge, Button, ButtonLink, Segmented, TextArea } from '../components/ui.tsx'
import { copyText } from '../lib/clipboard.ts'
import { downloadBlob } from '../lib/download.ts'
import { platformLabel } from '../lib/gameInfo.ts'
import { formatBytes } from '../lib/photos/rules.ts'
import { photoKey } from '../lib/photos/storageKeys.ts'
import { kvGetMany } from '../lib/storage/db.ts'
import { exportBaseName, exportEntries, postWarnings } from '../lib/workspace.ts'
import type { ExportPost, PhotoVersion } from '../lib/workspace.ts'
import { buildZip, safeName } from '../lib/zip.ts'
import { useCaptions } from '../state/CaptionsContext.tsx'
import { useOrganize } from '../state/OrganizeContext.tsx'
import { usePhotos } from '../state/PhotosContext.tsx'
import type { PhotoMeta } from '../state/PhotosContext.tsx'
import { useSession } from '../state/SessionContext.tsx'
import { isReady, useWorkspace } from '../state/WorkspaceContext.tsx'
import type { Post } from '../state/WorkspaceContext.tsx'

const VERSIONS: { id: PhotoVersion; label: string }[] = [
  { id: 'original', label: 'Original files' },
  { id: 'copy', label: 'Smaller copies' },
]

const sizeOf = (m: PhotoMeta, v: PhotoVersion) => (v === 'original' ? m.size : m.analysisBytes)

function PhotoStrip({ post, previews, photosById }: { post: Post; previews: Record<string, string>; photosById: Record<string, PhotoMeta> }) {
  const { movePhoto, makeCover, removePhoto, restorePhoto } = useWorkspace()
  const n = post.photoIds.length
  return (
    <div className="flex flex-col gap-3">
      {n === 0 ? (
        <p className="rounded-lg border border-dashed border-ink-600 px-4 py-4 text-center text-[12px] text-ink-400">
          No photos in this post. Add some back below.
        </p>
      ) : (
        <ol className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5" aria-label={`${post.label} post photos`}>
          {post.photoIds.map((id, i) => {
            const name = photosById[id]?.name ?? 'photo'
            return (
              <li key={id} className="group flex flex-col gap-1" data-photo-id={id}>
                <div className={cx('relative aspect-[4/3] overflow-hidden rounded-lg border bg-ink-800', i === 0 ? 'border-volt/70' : 'border-ink-700')}>
                  {previews[id] && <img src={previews[id]} alt="" className="size-full object-cover" />}
                  <span className="absolute top-1.5 left-1.5 rounded bg-ink-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-ink-100 tabular-nums backdrop-blur-sm">
                    {i === 0 ? 'Cover' : i + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-0.5">
                  <Button size="sm" variant="ghost" className="!h-8 !px-2" aria-label={`Move ${name} earlier`} disabled={i === 0} onClick={() => movePhoto(post.id, id, -1)}>
                    <ArrowLeft className="size-3.5" aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" className="!h-8 !px-2" aria-label={`Make ${name} the cover`} disabled={i === 0} onClick={() => makeCover(post.id, id)}>
                    <Star className="size-3.5" aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" className="!h-8 !px-2" aria-label={`Move ${name} later`} disabled={i === n - 1} onClick={() => movePhoto(post.id, id, 1)}>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" className="!h-8 !px-2 hover:!text-bad" aria-label={`Remove ${name} from this post`} onClick={() => removePhoto(post.id, id)}>
                    <X className="size-3.5" aria-hidden />
                  </Button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {post.removedIds.length > 0 && (
        <details className="rounded-lg border border-ink-700 bg-ink-900 px-3 py-2">
          <summary className="cursor-pointer text-[12px] text-ink-300">
            Not in this post ({post.removedIds.length})
          </summary>
          <ul className="mt-2 flex flex-wrap gap-2" aria-label={`${post.label} removed photos`}>
            {post.removedIds.map((id) => (
              <li key={id} className="flex flex-col items-center gap-1">
                {previews[id] && <img src={previews[id]} alt="" className="size-14 rounded-md border border-ink-700 object-cover opacity-60" />}
                <Button size="sm" variant="ghost" className="!h-7 !px-2 text-[12px]" aria-label={`Add ${photosById[id]?.name ?? 'photo'} back`} onClick={() => restorePhoto(post.id, id)}>
                  <Plus className="size-3.5" aria-hidden /> Add
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function PostCard({
  post,
  index,
  total,
  version,
  previews,
  photosById,
  onDownload,
  busy,
}: {
  post: Post
  index: number
  total: number
  version: PhotoVersion
  previews: Record<string, string>
  photosById: Record<string, PhotoMeta>
  onDownload: (post: Post) => void
  busy: boolean
}) {
  const { setIncluded, setPosted, movePost } = useWorkspace()
  const { facts, editOption } = useCaptions()
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const [sharing, setSharing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const metas = useMemo(() => post.photoIds.flatMap((id) => (photosById[id] ? [photosById[id]] : [])), [post.photoIds, photosById])
  const warnings = postWarnings(
    facts.platform,
    metas.map((m) => ({ name: m.name, size: sizeOf(m, version) })),
    version,
  )
  const ready = post.caption !== null && post.caption.text.trim() !== '' && post.photoIds.length > 0
  const textId = `post-caption-${post.id}`

  const copy = async (keep = false) => {
    if (!post.caption) return
    const ok = await copyText(post.caption.text)
    setCopied(ok ? 'ok' : 'fail')
    if (timer.current) clearTimeout(timer.current)
    if (!keep) timer.current = setTimeout(() => setCopied(null), 2500)
  }
  const closeShare = useCallback(() => {
    setSharing(false)
    setCopied(null)
  }, [])
  /** Copies the caption right away (while the tap still counts), then opens the steps. */
  const startShare = () => {
    setSharing(true)
    void copy(true)
  }

  return (
    <section
      aria-labelledby={`post-${post.id}`}
      data-post-id={post.id}
      className={cx('rounded-xl border bg-ink-850 transition-opacity', post.included ? 'border-ink-700' : 'border-ink-800 opacity-70')}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-700 px-4 py-3 sm:px-5">
        <span className="grid size-7 place-items-center rounded-md border border-ink-600 bg-ink-800 text-[12px] font-semibold text-ink-300 tabular-nums" aria-hidden>
          {index + 1}
        </span>
        <h2 id={`post-${post.id}`} className="font-display text-[15px] font-semibold tracking-tight">
          {post.label}
        </h2>
        <Badge>
          {post.photoIds.length} {post.photoIds.length === 1 ? 'photo' : 'photos'}
        </Badge>
        {post.posted && (
          <Badge tone="ok">
            <Check className="size-3" aria-hidden /> Posted
          </Badge>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" className="!px-2" aria-label={`Move ${post.label} post up`} disabled={index === 0} onClick={() => movePost(post.id, -1)}>
            <ArrowUp className="size-4" aria-hidden />
          </Button>
          <Button size="sm" variant="ghost" className="!px-2" aria-label={`Move ${post.label} post down`} disabled={index === total - 1} onClick={() => movePost(post.id, 1)}>
            <ArrowDown className="size-4" aria-hidden />
          </Button>
        </div>
      </header>

      <div className="grid gap-5 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PhotoStrip post={post} previews={previews} photosById={photosById} />

        <div className="flex flex-col gap-2.5">
          {post.caption ? (
            <>
              <label htmlFor={textId} className="text-[12px] font-medium text-ink-300">
                Caption
              </label>
              <TextArea
                id={textId}
                rows={6}
                value={post.caption.text}
                onChange={(e) => editOption(post.id as CategoryId, post.caption!.optionId, e.target.value)}
                className="min-h-36 resize-y text-[13.5px]"
              />
              <CaptionChecks text={post.caption.text} facts={facts} />
            </>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-ink-600 px-4 py-4">
              <p className="text-[13px] text-ink-300">No caption picked for this group yet.</p>
              <ButtonLink to="/captions" size="sm" variant="secondary">
                <MessageSquareText className="size-3.5" aria-hidden /> Pick a caption
              </ButtonLink>
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border border-warn/30 bg-warn/[0.07] px-3 py-2 text-[12px] text-warn" role="status">
              {warnings.map((w) => (
                <li key={w} className="flex gap-1.5">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {w}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => void copy()} disabled={!post.caption?.text.trim()}>
              <ClipboardCopy className="size-3.5" aria-hidden /> {copied === 'ok' ? 'Copied' : 'Copy caption'}
            </Button>
            <Button size="sm" variant="primary" onClick={startShare} disabled={!ready || busy}>
              <Share2 className="size-3.5" aria-hidden /> Share to Instagram
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onDownload(post)} disabled={!ready || busy}>
              <Download className="size-3.5" aria-hidden /> Download post (ZIP)
            </Button>
          </div>
          {sharing && post.caption && (
            <InstagramShareDialog
              label={post.label}
              caption={post.caption.text}
              metas={metas}
              previews={previews}
              version={version}
              copied={copied}
              onCopy={() => void copy(true)}
              onClose={closeShare}
            />
          )}
          {copied === 'fail' && !sharing && <p className="text-[12px] text-bad">Couldn’t copy. Select the text and copy it yourself.</p>}
          <span className="sr-only" role="status" aria-live="polite">
            {copied === 'ok' ? 'Caption copied.' : ''}
          </span>

          <div className="mt-2 flex flex-col gap-2 border-t border-ink-700 pt-3 text-[13px] text-ink-300">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-volt)]"
                checked={post.included}
                onChange={(e) => setIncluded(post.id, e.target.checked)}
              />
              Include in export
            </label>
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" className="size-4 accent-[var(--color-volt)]" checked={post.posted} onChange={(e) => setPosted(post.id, e.target.checked)} />
              I’ve posted this
            </label>
          </div>
        </div>
      </div>
    </section>
  )
}

export function WorkspacePage() {
  const { game } = useSession()
  const { items } = usePhotos()
  const { photosById } = useOrganize()
  const { facts, setupComplete } = useCaptions()
  const { loaded, posts, lastExportAt, recordExport } = useWorkspace()
  const [version, setVersion] = useState<PhotoVersion>('original')
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const previews = useMemo(
    () => Object.fromEntries(items.flatMap((i) => (i.status === 'ready' ? [[i.id, i.previewUrl]] : []))) as Record<string, string>,
    [items],
  )

  if (!loaded) return <div className="h-40 animate-pulse rounded-xl border border-ink-700 bg-ink-850" />

  const ready = posts.filter(isReady)
  const missingCaption = posts.filter((p) => !p.caption || !p.caption.text.trim()).length
  const exportBytes = ready.reduce((n, p) => n + p.photoIds.reduce((m, id) => m + (photosById[id] ? sizeOf(photosById[id], version) : 0), 0), 0)
  const exportPhotos = ready.reduce((n, p) => n + p.photoIds.length, 0)
  const posted = posts.filter((p) => p.posted).length
  const title = `${facts.team} vs. ${facts.opponent}, ${facts.dateLabel}`

  const runExport = async (list: Post[], fileName: string) => {
    setError(null)
    setNotice(null)
    const ids = list.flatMap((p) => p.photoIds)
    setExporting({ done: 0, total: ids.length })
    try {
      const blobs = await kvGetMany<Blob>(ids.map((id) => photoKey(id, version === 'original' ? 'original' : 'analysis')))
      const missing = blobs.filter((b) => !(b instanceof Blob)).length
      if (missing) throw new Error(`${missing === 1 ? '1 photo' : `${missing} photos`} couldn’t be read from this device. Try reloading the page.`)
      let k = 0
      const exportPosts: ExportPost[] = list.map((p) => ({
        label: p.label,
        caption: p.caption!.text,
        photos: p.photoIds.map((id) => ({ name: photosById[id]?.name ?? `${id}.jpg`, blob: blobs[k++]! })),
      }))
      const entries = exportEntries(exportPosts, version, { title, exportedAt: new Date() })
      const zip = await buildZip(entries, { onProgress: (n) => setExporting({ done: Math.min(n, ids.length), total: ids.length }) })
      downloadBlob(zip, `${fileName}.zip`)
      recordExport()
      setNotice(`Downloaded ${fileName}.zip (${formatBytes(zip.size)}). Check your Downloads folder.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The export failed.')
    } finally {
      setExporting(null)
    }
  }

  const base = exportBaseName(facts, game.date)
  const header = (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="eyebrow">Workspace</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-volt sm:text-[28px]">Final posts</h1>
        <p className="mt-1.5 text-sm text-ink-400">
          {posts.length > 0
            ? `${ready.length} of ${posts.length} posts ready to export${posted ? ` · ${posted} posted` : ''}`
            : 'Arrange photos and captions into posts, then export them.'}
        </p>
      </div>
    </div>
  )

  if (!setupComplete || posts.length === 0) {
    return (
      <div>
        {header}
        <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-700 bg-ink-850 p-6 sm:p-8">
          <Send className="size-6 text-volt" aria-hidden />
          <div>
            <h2 className="font-display text-lg font-semibold">{!setupComplete ? 'Finish Game Setup first' : 'No posts yet'}</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-400">
              {!setupComplete
                ? 'Posts use the game details and captions you’ve prepared, so Game Setup needs to be complete.'
                : 'Upload and organize photos, then pick a caption for each group. Each group becomes a post here.'}
            </p>
          </div>
          <ButtonLink to={!setupComplete ? '/setup' : '/organize'} variant="primary">
            {!setupComplete ? 'Go to Game Setup' : 'Go to Organize'} <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    )
  }

  return (
    <div>
      {header}
      <div className="flex flex-col gap-5">
        <section aria-labelledby="export-heading" className="flex flex-col gap-4 rounded-xl border border-ink-700 bg-ink-850 p-4 sm:p-5">
          <div className="flex flex-col gap-1">
            <h2 id="export-heading" className="font-display text-[15px] font-semibold tracking-tight">
              Export
            </h2>
            <p className="text-[13px] text-ink-400">
              A ZIP file with a folder for each post (photos in order, cover first, and <code className="text-ink-300">caption.txt</code>), plus{' '}
              <code className="text-ink-300">captions.txt</code> with every caption. Posting for {facts.platform ? platformLabel(facts.platform) : 'your platform'}.
            </p>
          </div>
          <Segmented name="photo-version" label="Photos" value={version} options={VERSIONS} onChange={setVersion} />
          <p className="-mt-2 text-[12px] leading-relaxed text-ink-500">
            {version === 'original'
              ? 'Full quality, exactly as uploaded. Originals can include camera details and the location where the photo was taken.'
              : 'At most 1200 pixels on the long side, JPEG, with camera and location details removed. Good for quick posting.'}
          </p>

          {missingCaption > 0 && (
            <p className="text-[12.5px] text-warn">
              {missingCaption === 1 ? '1 post has' : `${missingCaption} posts have`} no caption (none picked, or it’s empty) and won’t be exported.
            </p>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-bad">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
            </p>
          )}
          {notice && (
            <p role="status" className="flex items-start gap-2 rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-[13px] text-ok">
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> {notice}
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button variant="primary" disabled={ready.length === 0 || exporting !== null} onClick={() => void runExport(ready, base)}>
              {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
              {exporting ? `Preparing… ${exporting.done} of ${exporting.total} photos` : `Export ${ready.length} ${ready.length === 1 ? 'post' : 'posts'}`}
            </Button>
            <p className="text-[12px] text-ink-500">
              <ImageIcon className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
              {exportPhotos} {exportPhotos === 1 ? 'photo' : 'photos'}, about {formatBytes(exportBytes)}
              {lastExportAt ? ` · Last exported ${new Date(lastExportAt).toLocaleString()}` : ''}
            </p>
          </div>
          <p className="text-[12px] leading-relaxed text-ink-500">
            Exporting is the safest way to keep finished work: everything else is saved only in this browser on this device.
          </p>
        </section>

        {posts.map((post, i) => (
          <PostCard
            key={post.id}
            post={post}
            index={i}
            total={posts.length}
            version={version}
            previews={previews}
            photosById={photosById}
            busy={exporting !== null}
            onDownload={(p) => void runExport([p], safeName(`${base} ${p.label}`))}
          />
        ))}
      </div>
    </div>
  )
}
