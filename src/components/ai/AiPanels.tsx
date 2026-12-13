// Consent + cost confirmation before photos are sent to Anthropic, and the
// AI cost panel (estimates and what was actually spent on this device).
import { useId, useState } from 'react'
import { Coins, ExternalLink, ShieldCheck } from 'lucide-react'
import {
  ANALYSIS_BATCH_SIZE,
  MODEL_PRICING,
  PRICES_VERIFIED_ON,
  PRICING_URL,
  TYPICAL_ANALYSIS_SIZE,
  estimateAnalysis,
  estimateCaptions,
  formatUsd,
} from '../../../shared/pricing.ts'
import type { CostEstimate, ModelId } from '../../../shared/pricing.ts'
import { summarizeUsage, useAi } from '../../state/AiContext.tsx'
import type { PhotoMeta } from '../../state/PhotosContext.tsx'
import { cx } from '../styles.ts'
import { Button, ConfirmDialog } from '../ui.tsx'

export const RETENTION_URL = 'https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data'
export const TRAINING_URL = 'https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training'

const ESTIMATE_SIZES = [30, 50, 100, 200]

function A({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-volt underline-offset-2 hover:underline">
      {children}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  )
}

/** What is sent, to whom, and Anthropic's data policy. */
export function ConsentDetails() {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed text-ink-300 marker:text-ink-500">
      <li>
        GameDay Studio sends a <strong className="font-medium text-ink-100">resized copy</strong> of each photo (at most 1200 pixels, with
        location and camera details removed) to <strong className="font-medium text-ink-100">Anthropic</strong>, the company that makes
        Claude. Your original photos stay on this device.
      </li>
      <li>
        When you write captions with AI, the <strong className="font-medium text-ink-100">game details</strong> you entered and the AI’s
        short text descriptions of each photo group are sent too (text only, no photos).
      </li>
      <li>The app’s server passes everything to Anthropic and doesn’t store it.</li>
      <li>
        Anthropic’s policy for API data (checked December 2026): inputs and outputs are deleted within 30 days, unless they’re flagged for
        a usage-policy violation (kept up to 2 years) or must be kept by law. They aren’t used to train AI models by default.{' '}
        <A href={RETENTION_URL}>Data retention</A> · <A href={TRAINING_URL}>Model training</A>
      </li>
      <li>
        The AI is instructed to describe what is happening in each photo, never who is in it, and the app removes jersey numbers from its
        text. It isn’t asked to identify anyone.
      </li>
      <li>Only send photos your organization has the right to share, and follow your school’s media policy for student-athletes.</li>
    </ul>
  )
}

function EstimateBox({ model, est }: { model: ModelId; est: CostEstimate }) {
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-900 px-3.5 py-3 text-[13px]">
      <p className="flex items-center gap-2 font-medium text-ink-100">
        <Coins className="size-4 text-volt" aria-hidden />
        Estimated cost: about {formatUsd(est.typicalUsd)}
      </p>
      <p className="mt-1 text-ink-400">
        No more than {formatUsd(est.maxUsd)} · {est.photos} {est.photos === 1 ? 'photo' : 'photos'} in {est.requests}{' '}
        {est.requests === 1 ? 'request' : 'requests'} to {MODEL_PRICING[model].label}
      </p>
    </div>
  )
}

export function AnalyzeConfirmDialog({
  open,
  photos,
  onConfirm,
  onCancel,
}: {
  open: boolean
  photos: PhotoMeta[]
  onConfirm: () => void
  onCancel: () => void
}) {
  const { model, batchSize, consent, giveConsent } = useAi()
  const [agreed, setAgreed] = useState(false)
  const checkId = useId()
  const needsConsent = !consent
  const est = estimateAnalysis(
    model,
    photos.map((p) => ({ width: p.analysisWidth, height: p.analysisHeight })),
    batchSize,
  )
  const n = photos.length

  return (
    <ConfirmDialog
      open={open}
      wide
      title={needsConsent ? 'Send photos to Anthropic for AI analysis?' : `Organize ${n} ${n === 1 ? 'photo' : 'photos'} with AI?`}
      confirmVariant="primary"
      confirmLabel={`Send ${n} ${n === 1 ? 'photo' : 'photos'}`}
      confirmDisabled={needsConsent && !agreed}
      onCancel={() => {
        setAgreed(false)
        onCancel()
      }}
      onConfirm={() => {
        if (needsConsent) giveConsent()
        setAgreed(false)
        onConfirm()
      }}
      body={
        <div className="flex flex-col gap-4">
          {needsConsent ? (
            <ConsentDetails />
          ) : (
            <p className="text-[13px] text-ink-300">
              Resized copies of these photos will be sent to Anthropic for analysis. Originals stay on this device.
            </p>
          )}
          <EstimateBox model={model} est={est} />
          {needsConsent && (
            <label htmlFor={checkId} className="flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-200">
              <input
                id={checkId}
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--color-volt)]"
              />
              I understand, and I agree to send resized photo copies and game details to Anthropic.
            </label>
          )}
        </div>
      }
    />
  )
}

/** Shown before the first AI caption request when the user hasn't agreed yet. */
export function CaptionsConsentDialog({
  open,
  groups,
  onConfirm,
  onCancel,
}: {
  open: boolean
  groups: number
  onConfirm: () => void
  onCancel: () => void
}) {
  const { model, giveConsent } = useAi()
  const [agreed, setAgreed] = useState(false)
  const checkId = useId()
  const est = estimateCaptions(model, groups)
  return (
    <ConfirmDialog
      open={open}
      wide
      title="Send game details to Anthropic to write captions?"
      confirmVariant="primary"
      confirmLabel="Write captions"
      confirmDisabled={!agreed}
      onCancel={() => {
        setAgreed(false)
        onCancel()
      }}
      onConfirm={() => {
        giveConsent()
        setAgreed(false)
        onConfirm()
      }}
      body={
        <div className="flex flex-col gap-4">
          <ConsentDetails />
          <div className="rounded-lg border border-ink-600 bg-ink-900 px-3.5 py-3 text-[13px]">
            <p className="flex items-center gap-2 font-medium text-ink-100">
              <Coins className="size-4 text-volt" aria-hidden />
              Estimated cost: about {formatUsd(est.typicalUsd)}
            </p>
            <p className="mt-1 text-ink-400">
              No more than {formatUsd(est.maxUsd)} · {groups} {groups === 1 ? 'group' : 'groups'}, one text-only request each, to{' '}
              {MODEL_PRICING[model].label}
            </p>
          </div>
          <label htmlFor={checkId} className="flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-200">
            <input
              id={checkId}
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--color-volt)]"
            />
            I understand, and I agree to send resized photo copies and game details to Anthropic.
          </label>
        </div>
      }
    />
  )
}

function Row({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-ink-400">{label}</dt>
      <dd className="text-right">
        <span className="font-medium text-ink-100 tabular-nums">{value}</span>
        {detail && <span className="block text-[11px] text-ink-500 tabular-nums">{detail}</span>}
      </dd>
    </div>
  )
}

/** Estimates, real spending on this device, and consent status. */
export function AiCostPanel({ photos }: { photos: PhotoMeta[] }) {
  const { status, model, batchSize, consent, withdrawConsent, usage, resetUsage } = useAi()
  const [confirmReset, setConfirmReset] = useState(false)
  const pricing = MODEL_PRICING[model]
  const summary = summarizeUsage(usage)
  const live = status === 'live'
  const thisGame = estimateAnalysis(
    model,
    photos.map((p) => ({ width: p.analysisWidth, height: p.analysisHeight })),
    batchSize,
  )

  return (
    <details className="group rounded-xl border border-ink-700 bg-ink-850 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
        <Coins className="size-4 text-volt" aria-hidden />
        <span className="flex-1 text-sm font-medium">AI cost and privacy</span>
        <span className="text-[12px] text-ink-400 tabular-nums">
          {live || summary.total.costUsd > 0 ? `${formatUsd(summary.total.costUsd)} spent on this device` : 'AI not connected'}
        </span>
      </summary>
      <div className="grid gap-5 border-t border-ink-700 px-4 py-4 text-[13px] md:grid-cols-2">
        <section aria-labelledby="ai-est-heading">
          <h3 id="ai-est-heading" className="eyebrow">
            Estimated cost
          </h3>
          <p className="mt-1.5 text-ink-400">
            {pricing.label}: ${pricing.inputPerMTok.toFixed(2)} per million input tokens, ${pricing.outputPerMTok.toFixed(2)} per million
            output tokens. Prices checked {PRICES_VERIFIED_ON} (<A href={PRICING_URL}>pricing</A>).
          </p>
          <table className="mt-3 w-full text-left tabular-nums">
            <caption className="sr-only">Estimated AI cost by number of photos</caption>
            <thead className="text-[11px] tracking-wide text-ink-500 uppercase">
              <tr>
                <th className="py-1 font-medium">Photos</th>
                <th className="py-1 text-right font-medium">About</th>
                <th className="py-1 text-right font-medium">At most</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-700">
              {ESTIMATE_SIZES.map((count) => {
                const e = estimateAnalysis(model, Array.from({ length: count }, () => TYPICAL_ANALYSIS_SIZE), batchSize)
                return (
                  <tr key={count}>
                    <td className="py-1.5 text-ink-200">{count}</td>
                    <td className="py-1.5 text-right text-ink-100">{formatUsd(e.typicalUsd)}</td>
                    <td className="py-1.5 text-right text-ink-400">{formatUsd(e.maxUsd)}</td>
                  </tr>
                )
              })}
              {photos.length > 0 && (
                <tr>
                  <td className="py-1.5 text-ink-200">This game ({photos.length})</td>
                  <td className="py-1.5 text-right text-ink-100">{formatUsd(thisGame.typicalUsd)}</td>
                  <td className="py-1.5 text-right text-ink-400">{formatUsd(thisGame.maxUsd)}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] leading-snug text-ink-500">
            Based on 1200 × 900 photo copies sent {ANALYSIS_BATCH_SIZE} at a time. “At most” assumes every answer uses its full length
            limit, which the server enforces. Running organization again costs the same again.
          </p>
        </section>

        <section aria-labelledby="ai-spent-heading" className="flex flex-col gap-3">
          <div>
            <h3 id="ai-spent-heading" className="eyebrow">
              Spent on this device
            </h3>
            {summary.runs === 0 ? (
              <p className="mt-1.5 text-ink-400">
                {live ? 'Nothing yet.' : 'Nothing. Demo mode makes no AI requests and costs nothing.'}
              </p>
            ) : (
              <dl className="mt-1 divide-y divide-ink-700">
                <Row
                  label="Last run"
                  value={formatUsd(summary.lastRun!.costUsd)}
                  detail={`${summary.lastRun!.kind === 'captions' ? 'Captions for one group' : `${summary.lastRun!.photos} photos`} · ${summary.lastRun!.inputTokens.toLocaleString()} in / ${summary.lastRun!.outputTokens.toLocaleString()} out tokens`}
                />
                <Row
                  label="All runs"
                  value={formatUsd(summary.total.costUsd)}
                  detail={`${summary.total.photos} photos analyzed · ${summary.runs} ${summary.runs === 1 ? 'run' : 'runs'}`}
                />
              </dl>
            )}
            <p className="mt-2 text-[11px] leading-snug text-ink-500">
              Calculated from the token counts Anthropic reports for each request. Your Anthropic bill is the final word. For a hard
              cap, set a monthly spend limit in the Claude Console.
            </p>
            {summary.runs > 0 && (
              <Button size="sm" variant="ghost" className="-ml-3 mt-1" onClick={() => setConfirmReset(true)}>
                Clear cost history
              </Button>
            )}
          </div>

          <div className={cx('rounded-lg border px-3 py-2.5', consent ? 'border-ink-600' : 'border-ink-700')}>
            <p className="flex items-center gap-2 font-medium text-ink-200">
              <ShieldCheck className="size-4 text-volt" aria-hidden /> Photo sharing
            </p>
            {consent ? (
              <>
                <p className="mt-1 text-ink-400">
                  You agreed to send resized photo copies to Anthropic on {new Date(consent.acceptedAt).toLocaleDateString()}.
                </p>
                <Button size="sm" variant="ghost" className="-ml-3 mt-1" onClick={withdrawConsent}>
                  Withdraw agreement
                </Button>
              </>
            ) : (
              <p className="mt-1 text-ink-400">No photos have been shared. You’ll be asked before any are sent.</p>
            )}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={confirmReset}
        title="Clear cost history?"
        body="This removes the record of past AI costs from this device. It doesn’t change your Anthropic bill."
        confirmLabel="Clear history"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          resetUsage()
          setConfirmReset(false)
        }}
      />
    </details>
  )
}
