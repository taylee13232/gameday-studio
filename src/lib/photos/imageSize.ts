// Reads an image's pixel size from its header, before the browser decodes it.
// A small file can claim a huge size (a "decompression bomb") and decoding it
// could freeze or crash the tab, so such files are refused up front.

/** Larger than any phone or camera photo (200 MP sensors included). */
export const MAX_PIXELS = 210_000_000

export interface Size {
  width: number
  height: number
}

function jpegSize(b: Uint8Array): Size | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xff) {
      i++
      continue
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) {
      i += 2
      continue
    }
    const len = (b[i + 2] << 8) | b[i + 3]
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] }
    }
    i += 2 + len
  }
  return null
}

const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))

/** Size from the header, or null when the format isn't recognized (the browser decides then). */
export function headerSize(b: Uint8Array): Size | null {
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && ascii(b, 12, 4) === 'IHDR') {
    return { width: u32be(b, 16), height: u32be(b, 20) }
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpegSize(b)
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4)
    if (chunk === 'VP8X') return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 }
    if (chunk === 'VP8L') {
      const bits = u32be(new Uint8Array([b[24], b[23], b[22], b[21]]), 0)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    if (chunk === 'VP8 ') return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
  }
  return null
}

/** Reads just the start of the file (JPEG headers can follow a large EXIF block). */
export async function readHeaderSize(file: Blob): Promise<Size | null> {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
  return headerSize(head)
}

export function tooManyPixels(size: Size | null): boolean {
  return !!size && size.width * size.height > MAX_PIXELS
}
