// Minimal ZIP writer for exports. Files are stored without compression: photos
// are already compressed, and storing keeps this small and fast. Built as a Blob
// from the original Blobs, so large photos aren't copied into one big buffer.
// Limits: under 65,535 files and 4 GB in total (no ZIP64).

export interface ZipEntry {
  /** Path inside the ZIP, using "/" between folders. */
  name: string
  data: Blob | string
}

export const ZIP_MAX_BYTES = 0xffffffff - 1024 * 1024 // leave room for headers
const ZIP_MAX_ENTRIES = 0xffff

let crcTable: Uint32Array | null = null
function table(): Uint32Array {
  if (crcTable) return crcTable
  crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  return crcTable
}

export function crc32(bytes: Uint8Array, start = 0xffffffff): number {
  const t = table()
  let c = start
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

async function bytesOf(data: Blob | string): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof data === 'string') return new TextEncoder().encode(data)
  return new Uint8Array(await data.arrayBuffer())
}

export class ZipTooLargeError extends Error {
  constructor() {
    super('This export is larger than 4 GB, which a ZIP file can’t hold. Export fewer photos, or the smaller copies.')
  }
}

/**
 * Builds a ZIP. `onProgress` gets the number of files done.
 * Entry names should already be unique and safe (see `safeName`).
 */
export async function buildZip(entries: ZipEntry[], opts: { date?: Date; onProgress?: (done: number) => void; signal?: AbortSignal } = {}): Promise<Blob> {
  if (entries.length > ZIP_MAX_ENTRIES) throw new ZipTooLargeError()
  const { time, date } = dosDateTime(opts.date ?? new Date())
  const enc = new TextEncoder()
  const parts: (Blob | Uint8Array<ArrayBuffer>)[] = []
  const central: Uint8Array<ArrayBuffer>[] = []
  let offset = 0

  for (let i = 0; i < entries.length; i++) {
    if (opts.signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError')
    const e = entries[i]
    const name = enc.encode(e.name)
    const bytes = await bytesOf(e.data)
    const size = bytes.length
    if (offset + size + 30 + name.length > ZIP_MAX_BYTES) throw new ZipTooLargeError()
    const crc = (crc32(bytes) ^ 0xffffffff) >>> 0

    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // UTF-8 names
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)

    const cd = new Uint8Array(46 + name.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // made by
    cv.setUint16(6, 20, true) // needed
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, date, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    // extra, comment, disk, internal attrs, external attrs = 0
    cv.setUint32(42, offset, true)
    cd.set(name, 46)
    central.push(cd)

    // Keep the original Blob as the part (no extra copy held).
    parts.push(local, typeof e.data === 'string' ? bytes : e.data)
    offset += local.length + size
    opts.onProgress?.(i + 1)
  }

  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  return new Blob([...parts, ...central, end], { type: 'application/zip' })
}

/** A file or folder name that works on Windows, macOS and phones. */
export function safeName(raw: string, fallback = 'file'): string {
  const cleaned = raw
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must be removed
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim()
  return cleaned || fallback
}
