// Rules for which files can be added as photos.

export const MAX_PHOTOS = 200
export const MAX_FILE_BYTES = 50 * 1024 * 1024 // 50 MB

const EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'] as const
const MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const

/** Value for <input accept>. */
export const ACCEPT_ATTR = [...MIME_TYPES, ...EXTENSIONS.map((e) => `.${e}`)].join(',')

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ''
}

/** Returns why a file can't be added, or null if it's acceptable to try. */
export function rejectReason(file: { name: string; type: string; size: number }): string | null {
  const ext = extensionOf(file.name)
  const typeOk = (MIME_TYPES as readonly string[]).includes(file.type)
  const extOk = (EXTENSIONS as readonly string[]).includes(ext)
  if (!typeOk && !extOk) return 'Not a supported photo type. Use JPEG, PNG, WebP or HEIC.'
  if (file.size === 0) return 'The file is empty.'
  if (file.size > MAX_FILE_BYTES) return `Larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`
  return null
}

/** Identifies the same file added twice (name + size + modified time). */
export function fileFingerprint(file: { name: string; size: number; lastModified: number }): string {
  return `${file.name}|${file.size}|${file.lastModified}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}
