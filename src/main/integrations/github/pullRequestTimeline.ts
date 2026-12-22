import type { GitHubPullRequest } from '../../../shared/integrations/github/contracts.ts'
import {
  workItemTimelineEntryCatalog,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItems/workItemTimeline.ts'

type PullRequestTimelineEntry = Extract<
  WorkItemTimelineEntry,
  { payload: { repositoryId: number; number: number } }
>

/** The entries that record how a pull request changed since the timeline last mentioned it. */
export function pullRequestTimelineEntries(
  timeline: WorkItemTimelineEntry[],
  repositoryId: number,
  pullRequest: GitHubPullRequest
): WorkItemTimelineEntryInput[] {
  const previous = timeline.findLast(
    (entry): entry is PullRequestTimelineEntry =>
      'payload' in entry &&
      typeof entry.payload === 'object' &&
      entry.payload !== null &&
      'repositoryId' in entry.payload &&
      entry.payload.repositoryId === repositoryId &&
      'number' in entry.payload &&
      entry.payload.number === pullRequest.number
  )
  const payload = {
    repositoryId,
    number: pullRequest.number,
    state: pullRequest.state,
    draft: pullRequest.draft
  }
  const entries: WorkItemTimelineEntryInput[] = []
  const add = (type: PullRequestTimelineEntry['type']): void => {
    entries.push({
      type,
      description: `${workItemTimelineEntryCatalog[type].label} (#${pullRequest.number}).`,
      payload
    })
  }
  const last = previous?.payload
  if (
    last?.state === pullRequest.state &&
    (pullRequest.state !== 'open' || last.draft === pullRequest.draft)
  )
    return []
  if (!last) add('pull_request_created')
  if (pullRequest.state === 'merged') {
    add('pull_request_merged')
    entries.push({
      type: 'task_completed',
      description: 'Task completed after pull request merge.'
    })
  } else if (pullRequest.state === 'closed') add('pull_request_closed')
  else if (last)
    add(pullRequest.draft ? 'pull_request_moved_to_draft' : 'pull_request_ready_for_review')
  return entries
}
