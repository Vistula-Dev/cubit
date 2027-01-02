import type { SpecificationSources } from '../../../../shared/ideas/specificationSources'
import { plural } from '../../utils/plural'

/** Such as "2 of 3 discussions · 12 messages · 4 findings". */
export function describeSources(sources: SpecificationSources): string {
  return [
    `${sources.contributing.length} of ${plural(sources.discussions.length, 'discussion')}`,
    plural(sources.messages, 'message'),
    plural(sources.findings, 'finding'),
    plural(sources.decisions, 'adopted decision'),
    plural(sources.openQuestions, 'open question'),
    sources.revision !== null && `revision ${sources.revision}`
  ]
    .filter(Boolean)
    .join(' · ')
}
