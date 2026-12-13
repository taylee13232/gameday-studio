// Length counter, platform limit warnings and "Verify before posting" flags for
// one caption. Shared by the Captions page and the Workspace.
import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import { factCheck } from '../../../shared/captions.ts'
import { captionProblems } from '../../lib/captionProblems.ts'
import type { CaptionFacts } from '../../../shared/captions.ts'
import { platformLabel } from '../../lib/gameInfo.ts'
import { cx } from '../styles.ts'

export function CaptionChecks({ text, facts }: { text: string; facts: CaptionFacts }) {
  const flags = useMemo(() => factCheck(text, facts), [text, facts])
  const { limit, length, tags, overLength, overTags } = captionProblems(text, facts)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px]">
        <span className={cx('tabular-nums', overLength ? 'font-medium text-bad' : 'text-ink-500')}>
          {length.toLocaleString()}
          {limit?.max != null ? ` / ${limit.max.toLocaleString()}` : ''} characters
          {tags > 0 && (
            <span className={cx(overTags ? 'font-medium text-bad' : '')}>
              {' '}
              · {tags} {tags === 1 ? 'hashtag' : 'hashtags'}
              {limit?.maxHashtags != null ? ` / ${limit.maxHashtags}` : ''}
            </span>
          )}
        </span>
        {facts.platform && limit?.max == null && <span className="text-ink-500">{limit?.note}</span>}
      </div>
      {(overLength || overTags) && (
        <p className="text-[12px] text-bad" role="status">
          {overLength && facts.platform ? `Too long for ${platformLabel(facts.platform)}. ` : ''}
          {overTags ? `Too many hashtags (the limit is ${limit?.maxHashtags}).` : ''}
        </p>
      )}
      {flags.length > 0 && (
        <div className="rounded-lg border border-warn/30 bg-warn/[0.07] px-3 py-2 text-[12px] text-warn" role="status">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-3.5" aria-hidden /> Verify before posting
          </p>
          <ul className="mt-1 flex flex-col gap-0.5 text-ink-300">
            {flags.slice(0, 5).map((f, i) => (
              <li key={`${f.kind}-${f.text}-${i}`}>
                <span className="font-medium text-ink-100">“{f.text}”</span> {f.message}
              </li>
            ))}
            {flags.length > 5 && <li>…and {flags.length - 5} more.</li>}
          </ul>
        </div>
      )}
    </>
  )
}
