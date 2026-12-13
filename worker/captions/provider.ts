// The interface any caption writer plugs into: templates (demo) or Claude (live).
import type { CaptionDraft, CaptionsRequest } from '../../shared/captions.ts'
import type { AnalysisUsage } from '../../shared/analysis.ts'

export interface CaptionProvider {
  readonly mode: 'demo' | 'live'
  readonly model: string
  write(req: CaptionsRequest): Promise<{ captions: CaptionDraft[]; usage?: AnalysisUsage }>
}
