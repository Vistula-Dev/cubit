import type { Conversation } from '../conversations.ts'
import type { WorkItemData } from '../projects.ts'
import type { CheckResult, ProjectCheck } from './checks.ts'
import { currentVerdict, reviewMarker, reviewMarkerName } from './reviewVerdict.ts'
import type { WorkItemTimelineEntry } from './workItemTimeline.ts'

export interface ReviewCheck {
  check: ProjectCheck
  status: 'pending' | 'running' | 'successful' | 'failed'
  result?: CheckResult
}

export function getReviewChecks(timeline: readonly WorkItemTimelineEntry[]): ReviewCheck[] {
  const start = timeline.findLastIndex(({ type }) => type === 'checks_started')
  const entry = timeline[start]
  if (entry?.type !== 'checks_started') return []
  const events = timeline.slice(start + 1)
  const complete = events.some(({ type }) => type === 'checks_complete')
  return (entry.payload ?? []).map((check) => {
    const result = events.findLast(
      (event) =>
        (event.type === 'check_successful' || event.type === 'check_failed') &&
        event.payload.checkId === check.id
    )
    if (result?.type === 'check_successful' || result?.type === 'check_failed')
      return {
        check,
        status: result.payload.outcome === 'pass' ? 'successful' : 'failed',
        result: result.payload
      }
    const running = events.some(
      (event) => event.type === 'check_started' && event.payload.id === check.id
    )
    return { check, status: complete ? 'failed' : running ? 'running' : 'pending' }
  })
}

export type ReviewChangeRequestReason = 'findings' | 'failedChecks' | 'pullRequestConflict'

export function reviewChangeRequestReasons(
  conversation: Pick<Conversation, 'turns'>,
  workItem: Pick<WorkItemData, 'reviewRuns' | 'timeline'>,
  pullRequestConflict = false
): ReviewChangeRequestReason[] {
  const reasons: ReviewChangeRequestReason[] = []
  if (currentVerdict(workItem, conversation)?.outcome === 'changesNeeded') reasons.push('findings')
  if (getReviewChecks(workItem.timeline).some((check) => check.status === 'failed'))
    reasons.push('failedChecks')
  if (pullRequestConflict) reasons.push('pullRequestConflict')
  return reasons
}

/** A Review answer without its hidden marker, also while the marker is still streaming. */
export function getReviewMessage(text: string): string {
  const message = text.replace(reviewMarker, '')
  const start = message.lastIndexOf('<!--')
  if (start < 0) return message.trimEnd()
  const rest = message
    .slice(start + 4)
    .trimStart()
    .toLowerCase()
  // Only what can still become a marker is cut, so that report text after a mention stays.
  const unfinished =
    reviewMarkerName.startsWith(rest) ||
    (rest.startsWith(reviewMarkerName) &&
      /^(:\s*[a-z]*\s*-{0,2})?$/.test(rest.slice(reviewMarkerName.length)))
  return (unfinished ? message.slice(0, start) : message).trimEnd()
}
