// The interface any image-understanding service plugs into.
// demo.ts: placeholder results from photo ids only (no images).
// claude.ts: real analysis by Claude from resized photos.
import type { AnalysisUsage, AnalyzeErrorCode, AnalyzeRequestPhoto, PhotoAnalysis } from '../../shared/analysis.ts'

export interface AnalyzeInputPhoto extends AnalyzeRequestPhoto {
  /** JPEG bytes of the resized copy. Live mode only. */
  jpeg?: Uint8Array
}

export interface AnalyzeOutcome {
  results: PhotoAnalysis[]
  failed: { id: string; reason: string }[]
  usage?: AnalysisUsage
}

export interface AnalysisProvider {
  readonly mode: 'demo' | 'live'
  readonly model: string
  analyze(photos: AnalyzeInputPhoto[]): Promise<AnalyzeOutcome>
}

/** A failure the route turns into a clear HTTP error for the app. */
export class ProviderError extends Error {
  readonly status: number
  readonly code: AnalyzeErrorCode
  constructor(status: number, code: AnalyzeErrorCode, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
