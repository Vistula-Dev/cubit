import type { Conversation } from '../conversations.ts'
import type {
  GitHubPullRequest,
  GitHubPullRequestRequirements
} from '../integrations/github/contracts.ts'
import type { CheckResult, ProjectCheck } from './checks.ts'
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

const reviewMarker = /<!--\s*cubit-review-changes:\s*(required|none)\s*-->/gi

export function reviewNeedsImplementationChanges(
  conversation: Pick<Conversation, 'purpose' | 'turns'>
): boolean {
  const turn = conversation.turns.at(-1)
  if (conversation.purpose !== 'review' || turn?.status !== 'completed') return false
  const status = [...turn.assistantText.matchAll(reviewMarker)].at(-1)?.[1]
  if (status) return status.toLowerCase() === 'required'
  return turn.assistantText
    .split(/^#{1,6}[ \t]+/m)
    .slice(1)
    .some((section) => {
      const newline = section.indexOf('\n')
      if (newline < 0) return false
      const heading = section.slice(0, newline).replaceAll('**', '').trim()
      if (
        !/^(?:must[ -]fix|required(?: implementation)? (?:changes|fixes)|action items|actionable findings)(?:\s*\(\d+\))?[\s:#]*$/i.test(
          heading
        )
      )
        return false
      const content = section
        .slice(newline + 1)
        .trim()
        .replace(/^(?:[-*]|\d+[.)])\s+/, '')
        .replaceAll('**', '')
      return (
        Boolean(content) &&
        !/^(?:none\b|nothing to (?:change|fix)\b|no (?:(?:actionable|required|implementation)\s+)*(?:changes|fixes|issues|findings|action items)\b)/i.test(
          content
        )
      )
    })
}

export type ReviewChangeRequestReason =
  'findings' | 'failedChecks' | 'pullRequestConflict' | 'pullRequestCheck' | 'pullRequestBehind'

/** Whether the Review model knows enough about one of the reasons to draft the request. */
export function canDraftFromReview(reasons: readonly ReviewChangeRequestReason[]): boolean {
  return reasons.some((reason) => reason !== 'pullRequestCheck' && reason !== 'pullRequestBehind')
}

/** What GitHub last said about a pull request that an agent could repair. */
export function pullRequestChangeReasons(
  pr: Pick<GitHubPullRequest, 'state' | 'mergeState'> | null | undefined,
  requirements?: GitHubPullRequestRequirements
): ReviewChangeRequestReason[] {
  if (pr?.state !== 'open') return []
  const available = requirements?.status === 'available' ? requirements : null
  const reasons: ReviewChangeRequestReason[] = []
  if (pr.mergeState === 'dirty' || available?.conflicts) reasons.push('pullRequestConflict')
  // Optional checks do not block a merge, so they are no reason by themselves.
  if (available?.required.some(({ result }) => result === 'failed'))
    reasons.push('pullRequestCheck')
  if (pr.mergeState === 'behind') reasons.push('pullRequestBehind')
  return reasons
}

export function reviewChangeRequestReasons(
  conversation: Pick<Conversation, 'purpose' | 'turns'>,
  timeline: readonly WorkItemTimelineEntry[],
  pullRequestConflict = false
): ReviewChangeRequestReason[] {
  const reasons: ReviewChangeRequestReason[] = []
  if (reviewNeedsImplementationChanges(conversation)) reasons.push('findings')
  if (getReviewChecks(timeline).some((check) => check.status === 'failed'))
    reasons.push('failedChecks')
  if (pullRequestConflict) reasons.push('pullRequestConflict')
  return reasons
}

export function getReviewMessage(text: string): string {
  return text.replace(reviewMarker, '').trimEnd()
}
