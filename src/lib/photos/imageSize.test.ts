import { describe, expect, it } from 'vitest'
import { MAX_PIXELS, headerSize, readHeaderSize, tooManyPixels } from './imageSize.ts'

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]

function png(w: number, h: number) {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, 2, 0, 0, 0])
}
function jpeg(w: number, h: number) {
  // SOI, an APP1 block to skip, then SOF0.
  const app1 = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0, 0]
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
  return new Uint8Array([0xff, 0xd8, ...app1, ...sof, 0xff, 0xd9])
}
function webpX(w: number, h: number) {
  const t = (s: string) => [...s].map((c) => c.charCodeAt(0))
  return new Uint8Array([...t('RIFF'), 0, 0, 0, 0, ...t('WEBP'), ...t('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)])
}

describe('image header size', () => {
  it('reads PNG, JPEG and WebP sizes', () => {
    expect(headerSize(png(4000, 3000))).toEqual({ width: 4000, height: 3000 })
    expect(headerSize(jpeg(6000, 4000))).toEqual({ width: 6000, height: 4000 })
    expect(headerSize(webpX(1920, 1080))).toEqual({ width: 1920, height: 1080 })
  })

  it('returns null for formats it doesn’t know (the browser decides)', () => {
    expect(headerSize(new Uint8Array([1, 2, 3, 4]))).toBeNull()
    expect(headerSize(new Uint8Array(0))).toBeNull()
  })

  it('refuses pixel bombs but allows 200 MP camera photos', async () => {
    expect(tooManyPixels(headerSize(png(50_000, 50_000)))).toBe(true)
    expect(tooManyPixels({ width: 16320, height: 12240 })).toBe(false)
    expect(tooManyPixels(null)).toBe(false)
    expect(MAX_PIXELS).toBeGreaterThan(16320 * 12240)
    expect(await readHeaderSize(new Blob([png(65535, 65535)]))).toEqual({ width: 65535, height: 65535 })
  })
})
