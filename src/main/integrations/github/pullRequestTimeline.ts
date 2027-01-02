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
  pullRequest: GitHubPullRequest,
  mergedAt: string | null
): WorkItemTimelineEntryInput[] {
  const recorded = timeline.filter(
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
    draft: pullRequest.draft,
    ...(mergedAt ? { mergedAt } : {})
  }
  const entries: WorkItemTimelineEntryInput[] = []
  const add = (type: PullRequestTimelineEntry['type']): void => {
    entries.push({
      type,
      description: `${workItemTimelineEntryCatalog[type].label} (#${pullRequest.number}).`,
      payload
    })
  }
  const last = recorded.at(-1)?.payload
  // A merge is final, so a later answer that says otherwise is out of date.
  if (last?.state === 'merged') return []
  const changed =
    last?.state !== pullRequest.state ||
    (pullRequest.state === 'open' && last.draft !== pullRequest.draft)
  if (!last) add('pull_request_created')
  if (changed && pullRequest.state === 'merged') {
    add('pull_request_merged')
    entries.push({
      type: 'task_completed',
      description: 'Task completed after pull request merge.'
    })
  } else if (changed && pullRequest.state === 'closed') add('pull_request_closed')
  else if (changed && last)
    add(pullRequest.draft ? 'pull_request_moved_to_draft' : 'pull_request_ready_for_review')
  const autoMerge =
    recorded.findLast(
      ({ type }) =>
        type === 'pull_request_auto_merge_enabled' || type === 'pull_request_auto_merge_disabled'
    )?.type === 'pull_request_auto_merge_enabled'
  if (pullRequest.state === 'open' && pullRequest.autoMerge !== autoMerge)
    add(
      pullRequest.autoMerge ? 'pull_request_auto_merge_enabled' : 'pull_request_auto_merge_disabled'
    )
  return entries
}
