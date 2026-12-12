// The interface any image-understanding service plugs into.
// Stage 3 ships the demo provider; Stage 4 adds a Claude provider.
import type { AnalyzeRequestPhoto, PhotoAnalysis } from '../../shared/analysis.ts'

export interface AnalysisProvider {
  readonly mode: 'demo' | 'live'
  analyze(photos: AnalyzeRequestPhoto[]): Promise<PhotoAnalysis[]>
}
