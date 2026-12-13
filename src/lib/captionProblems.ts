import { PLATFORM_LIMITS, hashtagCount, platformLength } from '../../shared/captions.ts'
import type { CaptionFacts } from '../../shared/captions.ts'

/** Length, hashtag count and whether either is over the platform's limit. */
export function captionProblems(text: string, facts: CaptionFacts) {
  const limit = facts.platform ? PLATFORM_LIMITS[facts.platform] : null
  const length = platformLength(text, facts.platform)
  const tags = hashtagCount(text)
  return {
    limit,
    length,
    tags,
    overLength: limit?.max != null && length > limit.max,
    overTags: limit?.maxHashtags != null && tags > limit.maxHashtags,
  }
}
