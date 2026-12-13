// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  ANALYSIS_MAX_INPUT_TOKENS,
  ANALYSIS_MAX_REQUEST_COST_USD,
  MODEL_PRICING,
  TYPICAL_ANALYSIS_SIZE,
  estimateAnalysis,
  formatUsd,
  imageTokens,
  requestCostUsd,
} from '../shared/pricing.ts'

describe('pricing', () => {
  it('uses the verified Haiku 5.5 prices, including the long-prompt rate', () => {
    expect(MODEL_PRICING['claude-haiku-5-5']).toMatchObject({ inputPerMTok: 0.1, outputPerMTok: 0.5, longPromptThreshold: 100_000 })
    expect(requestCostUsd('claude-haiku-5-5', 0, 1_000_000)).toBeCloseTo(0.5)
    expect(requestCostUsd('claude-haiku-5-5', 100_000, 0)).toBeCloseTo(0.01)
    expect(requestCostUsd('claude-haiku-5-5', 100_001, 0)).toBeCloseTo(0.0500005)
  })

  it('counts image tokens per 28-pixel patch', () => {
    expect(imageTokens(1200, 800)).toBe(1247)
    expect(imageTokens(1200, 900)).toBe(1419)
    expect(imageTokens(28, 28)).toBe(1)
  })

  it('gives estimates for 30, 50, 100 and 200 photos that stay small and below the ceilings', () => {
    const rows = [30, 50, 100, 200].map((n) => estimateAnalysis('claude-haiku-5-5', Array.from({ length: n }, () => TYPICAL_ANALYSIS_SIZE)))
    for (const r of rows) {
      expect(r.maxUsd).toBeGreaterThan(r.typicalUsd)
      expect(r.requests).toBe(Math.ceil(r.photos / 10))
    }
    // Written into docs/PLAN.md; update both if prices or the formula change.
    expect(rows.map((r) => formatUsd(r.typicalUsd))).toEqual(['$0.0072', '$0.012', '$0.024', '$0.048'])
    expect(rows.map((r) => formatUsd(r.maxUsd))).toEqual(['$0.012', '$0.021', '$0.041', '$0.083'])
  })

  it('a full batch of the largest allowed photos on Haiku fits the per-request limits', () => {
    const e = estimateAnalysis('claude-haiku-5-5', Array.from({ length: 10 }, () => ({ width: 1600, height: 1600 })))
    expect(e.requests).toBe(1)
    expect(e.inputTokens).toBeLessThan(ANALYSIS_MAX_INPUT_TOKENS)
    expect(e.maxUsd).toBeLessThan(ANALYSIS_MAX_REQUEST_COST_USD)
  })

  it('formats tiny and normal amounts', () => {
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(0.00012)).toBe('$0.0001')
    expect(formatUsd(0.0712)).toBe('$0.071')
    expect(formatUsd(3.456)).toBe('$3.46')
  })
})
