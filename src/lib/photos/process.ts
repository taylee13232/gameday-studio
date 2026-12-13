// Turns an uploaded photo into two smaller JPEG copies, entirely in the browser:
//  - analysis copy (max 1200 px on the long edge): what Stage 4 will send to the AI
//  - preview (max 640 px): fast thumbnails in the grid
//
// Both are re-drawn onto a canvas and re-encoded, which leaves behind ALL of the
// original file's embedded metadata (EXIF), including GPS location, camera
// serial numbers and timestamps. The original file itself is kept unchanged,
// on this device only.

import { readHeaderSize, tooManyPixels } from './imageSize.ts'

export const ANALYSIS_MAX_EDGE = 1200
export const PREVIEW_MAX_EDGE = 640
const ANALYSIS_QUALITY = 0.85
const PREVIEW_QUALITY = 0.8

export interface ProcessedImage {
  /** Original pixel size, after applying the camera's rotation. */
  width: number
  height: number
  analysis: Blob
  analysisWidth: number
  analysisHeight: number
  preview: Blob
}

export class ImageDecodeError extends Error {
  constructor() {
    super('This browser can’t open this file. For iPhone HEIC photos, use Safari or export as JPEG.')
    this.name = 'ImageDecodeError'
  }
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function context(c: AnyCanvas): Ctx {
  const ctx = c.getContext('2d') as Ctx | null
  if (!ctx) throw new Error('Image processing isn’t available in this browser.')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

export function fitWithin(w: number, h: number, maxEdge: number): [number, number] {
  const scale = Math.min(1, maxEdge / Math.max(w, h))
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))]
}

/**
 * Downscales in steps of at most 2× for clean results in every browser
 * (one big jump can look jagged), then draws onto a white background so
 * transparent PNGs don't turn black as JPEG.
 */
function resize(source: CanvasImageSource & { width: number; height: number }, maxEdge: number): AnyCanvas {
  const [tw, th] = fitWithin(source.width, source.height, maxEdge)
  let current: CanvasImageSource & { width: number; height: number } = source
  let cw = source.width
  let ch = source.height
  while (cw / 2 >= tw && ch / 2 >= th) {
    cw = Math.round(cw / 2)
    ch = Math.round(ch / 2)
    const step = makeCanvas(cw, ch)
    context(step).drawImage(current, 0, 0, cw, ch)
    current = step
  }
  const out = makeCanvas(tw, th)
  const ctx = context(out)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, tw, th)
  ctx.drawImage(current, 0, 0, tw, th)
  return out
}

function toJpeg(c: AnyCanvas, quality: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/jpeg', quality })
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t encode the image.'))), 'image/jpeg', quality),
  )
}

export class ImageTooLargeError extends Error {
  constructor() {
    super('This image is too large in pixels to open safely (over 200 megapixels). Export a smaller copy and try again.')
    this.name = 'ImageTooLargeError'
  }
}

export async function processImage(file: Blob): Promise<ProcessedImage> {
  if (tooManyPixels(await readHeaderSize(file).catch(() => null))) throw new ImageTooLargeError()
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new ImageDecodeError()
  }
  try {
    const analysisCanvas = resize(bitmap, ANALYSIS_MAX_EDGE)
    const previewCanvas = resize(analysisCanvas, PREVIEW_MAX_EDGE)
    const [analysis, preview] = await Promise.all([
      toJpeg(analysisCanvas, ANALYSIS_QUALITY),
      toJpeg(previewCanvas, PREVIEW_QUALITY),
    ])
    return {
      width: bitmap.width,
      height: bitmap.height,
      analysis,
      analysisWidth: analysisCanvas.width,
      analysisHeight: analysisCanvas.height,
      preview,
    }
  } finally {
    bitmap.close()
  }
}
