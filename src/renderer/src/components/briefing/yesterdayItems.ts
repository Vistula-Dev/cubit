import { localDay } from '../../../../shared/localDay.ts'
import { getWorkItemLifecycle } from '../../../../shared/workItems/workItemLifecycle.ts'
import type { WorkItem } from '../../models/WorkItem.ts'
import { workItemTab, type BriefingItem, type BriefingRecords } from './briefingItem.ts'
import { settledRunItems } from './runFailures.ts'

/** The pull request of a Work Item that merged on a day. */
function mergedItem(
  { id: workItemId, projectId, name, timeline }: WorkItem,
  day: string
): BriefingItem | null {
  for (const entry of timeline.toReversed()) {
    if (entry.type !== 'pull_request_merged') continue
    // Cubit may notice a merge only days later.
    const since = entry.payload.mergedAt ?? entry.timestamp
    if (localDay(since) !== day) continue
    return {
      id: entry.id,
      kind: 'merged',
      projectId,
      title: name,
      detail: `Pull request #${entry.payload.number} merged`,
      since,
      link: { kind: 'place', place: { kind: 'pullRequest', projectId, workItemId } }
    }
  }
  return null
}

/** A Work Item that was completed at the end of a day, other than by a merge. */
function completedItem(
  { id, projectId, name, timeline }: WorkItem,
  day: string
): BriefingItem | null {
  const untilThen = timeline.filter(({ timestamp }) => localDay(timestamp) <= day)
  const index = untilThen.findLastIndex(
    ({ type }) => type === 'task_completed' || type === 'moved_to_complete'
  )
  const completion = untilThen[index]
  if (
    !completion ||
    localDay(completion.timestamp) !== day ||
    getWorkItemLifecycle(untilThen) !== 'completed' ||
    untilThen[index - 1]?.type === 'pull_request_merged'
  )
    return null
  return {
    id: completion.id,
    kind: 'completed',
    projectId,
    title: name,
    detail: 'Completed',
    since: completion.timestamp,
    link: workItemTab(id)
  }
}

/** What finished on a day, and the failures of that day that were settled since. */
export function historyItems(
  { workItems, conversations }: BriefingRecords,
  day: string
): BriefingItem[] {
  return [
    ...workItems.flatMap((item) => mergedItem(item, day) ?? completedItem(item, day) ?? []),
    ...workItems.flatMap((item) => settledRunItems(item, day, conversations))
  ]
}
