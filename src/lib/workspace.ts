// Final workspace helpers: per-platform image guidance and the export layout.
import type { CaptionFacts } from '../../shared/captions.ts'
import type { PlatformId } from '../../shared/types.ts'
import { safeName } from './zip.ts'
import type { ZipEntry } from './zip.ts'

/**
 * Images per post and per-image limits, from each platform's official developer
 * docs (checked 2026-12-12). They describe publishing through the platforms'
 * APIs; the apps may differ, so the workspace shows them as warnings only.
 */
export interface ImageGuidance {
  maxImages: number | null
  maxImageBytes: number | null
  /** Formats the docs name; null when the docs name none. */
  formats: string[] | null
  source: string | null
}

const MB = 1024 * 1024
export const IMAGE_GUIDANCE: Record<PlatformId, ImageGuidance> = {
  instagram: {
    maxImages: 20,
    maxImageBytes: 8 * MB,
    formats: ['JPEG'],
    source: 'https://developers.facebook.com/docs/instagram-platform/content-publishing/',
  },
  x: { maxImages: 20, maxImageBytes: 5 * MB, formats: ['JPEG', 'PNG', 'GIF', 'WEBP'], source: 'https://docs.x.com/x-api/media/introduction' },
  threads: { maxImages: 20, maxImageBytes: 8 * MB, formats: ['JPEG', 'PNG'], source: 'https://developers.facebook.com/docs/threads/posts' },
  tiktok: { maxImages: 35, maxImageBytes: null, formats: null, source: 'https://developers.tiktok.com/doc/content-posting-api-reference-photo-post' },
  linkedin: {
    maxImages: 20,
    maxImageBytes: null,
    formats: ['JPEG', 'PNG', 'GIF'],
    source: 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/multiimage-post-api',
  },
  facebook: { maxImages: null, maxImageBytes: null, formats: null, source: null },
}

export type PhotoVersion = 'original' | 'copy'

export interface ExportPhoto {
  /** File name the user uploaded. */
  name: string
  blob: Blob
}

export interface ExportPost {
  label: string
  caption: string
  photos: ExportPhoto[]
}

const pad = (n: number) => String(n).padStart(2, '0')

function formatOf(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'jpg' || ext === 'jpeg') return 'JPEG'
  if (ext === 'png') return 'PNG'
  if (ext === 'gif') return 'GIF'
  if (ext === 'webp') return 'WEBP'
  if (ext === 'heic' || ext === 'heif') return 'HEIC'
  return ext.toUpperCase()
}

/** File name inside the ZIP. Copies are always JPEG. */
export function exportPhotoName(index: number, name: string, version: PhotoVersion): string {
  const base = safeName(name.replace(/\.[^.]+$/, ''), 'photo')
  const ext = version === 'copy' ? 'jpg' : (name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  return `${pad(index + 1)} ${base}.${ext}`
}

/** Warnings for one post on the chosen platform. */
export function postWarnings(
  platform: PlatformId | '',
  photos: { name: string; size: number }[],
  version: PhotoVersion,
): string[] {
  if (!platform) return []
  const g = IMAGE_GUIDANCE[platform]
  const label = { instagram: 'Instagram', x: 'X', threads: 'Threads', tiktok: 'TikTok', linkedin: 'LinkedIn', facebook: 'Facebook' }[platform]
  const out: string[] = []
  if (g.maxImages != null && photos.length > g.maxImages) {
    out.push(`${label} allows up to ${g.maxImages} images in one post. Remove ${photos.length - g.maxImages} or split this into two posts.`)
  }
  if (version === 'original') {
    if (g.maxImageBytes != null) {
      const big = photos.filter((p) => p.size > g.maxImageBytes!).length
      if (big) out.push(`${big === 1 ? '1 original is' : `${big} originals are`} over ${label}’s ${g.maxImageBytes / MB} MB limit per image. Export the smaller copies instead.`)
    }
    if (g.formats) {
      const odd = photos.filter((p) => !g.formats!.includes(formatOf(p.name))).length
      if (odd) out.push(`${odd === 1 ? '1 original isn’t' : `${odd} originals aren’t`} in a format ${label} accepts (${g.formats.join(', ')}). The smaller copies are JPEG.`)
    }
  }
  return out
}

export function exportBaseName(f: CaptionFacts, gameDate: string): string {
  return safeName(`GameDay ${f.team} vs ${f.opponent} ${gameDate}`.trim(), 'GameDay export')
}

/** Folder per post (photos + caption.txt), plus captions.txt with every post. */
export function exportEntries(posts: ExportPost[], version: PhotoVersion, info: { title: string; exportedAt: Date }): ZipEntry[] {
  const entries: ZipEntry[] = []
  const summary: string[] = [
    info.title,
    `Exported from GameDay Studio on ${info.exportedAt.toLocaleString('en-US')}.`,
    version === 'original'
      ? 'Photos are the original files, including any camera and location data they contain.'
      : 'Photos are smaller copies (at most 1200 pixels) with camera and location data removed.',
    'Captions use only the game details entered in Game Setup. Check anything you edited before posting.',
    '',
  ]
  posts.forEach((post, i) => {
    const folder = `${pad(i + 1)} ${safeName(post.label, 'Post')}`
    post.photos.forEach((p, j) => entries.push({ name: `${folder}/${exportPhotoName(j, p.name, version)}`, data: p.blob }))
    entries.push({ name: `${folder}/caption.txt`, data: post.caption })
    summary.push(`=== ${pad(i + 1)} ${post.label} (${post.photos.length} ${post.photos.length === 1 ? 'photo' : 'photos'}) ===`, post.caption, '')
  })
  entries.push({ name: 'captions.txt', data: summary.join('\n') })
  return entries
}
