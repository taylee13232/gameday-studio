// DEMO caption provider: fixed templates, no AI, no cost.
import { DEFAULT_ANALYSIS_MODEL } from '../../shared/pricing.ts'
import type { CaptionProvider } from './provider.ts'
import { templateCaptions } from './templates.ts'

export const demoCaptionProvider: CaptionProvider = {
  mode: 'demo',
  model: DEFAULT_ANALYSIS_MODEL,
  async write(req) {
    return { captions: templateCaptions(req.facts, req.group.groupId, req.variant ?? 0) }
  },
}
