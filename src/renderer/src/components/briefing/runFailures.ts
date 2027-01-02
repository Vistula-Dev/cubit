import type { ConversationSummary } from '../../../../shared/conversations.ts'
import { localDay } from '../../../../shared/localDay.ts'
import type { Run } from '../../../../shared/workItems/runs.ts'
import { getCurrentWorkItemTimeline } from '../../../../shared/workItems/workItemTimeline.ts'
import type { WorkItem } from '../../models/WorkItem.ts'
import { conversationTab, workItemTab, type BriefingItem } from './briefingItem.ts'

export type RunStage = 'implementation' | 'review'
const runStageNames: Record<RunStage, string> = {
  implementation: 'Implementation',
  review: 'Review'
}

export interface StoppedRun {
  stage: RunStage
  run: Run
}

export function stageConversation(
  { id }: WorkItem,
  stage: RunStage,
  conversations: ConversationSummary[]
): ConversationSummary | undefined {
  return conversations.find(({ workItemId, purpose }) => workItemId === id && purpose === stage)
}

/** The failed or interrupted Run that the current stage of a Work Item still waits for. */
export function openStoppedRun({
  lifecycleState,
  timeline,
  implementationRuns,
  reviewRuns
}: WorkItem): StoppedRun | null {
  const stage =
    lifecycleState === 'implementing'
      ? 'implementation'
      : lifecycleState === 'review'
        ? 'review'
        : null
  const run = (stage === 'review' ? reviewRuns : implementationRuns).at(-1)
  // A Run from before the Work Item returned to Draft no longer counts.
  const startedAt = getCurrentWorkItemTimeline(timeline)[0].timestamp
  return stage &&
    run &&
    // A Run is paused when its Turn was interrupted.
    (run.status === 'failed' || run.status === 'paused') &&
    Date.parse(run.startedAt) >= Date.parse(startedAt)
    ? { stage, run }
    : null
}

export function stoppedRunItem(
  { stage, run }: StoppedRun,
  workItem: WorkItem,
  conversation?: ConversationSummary
): BriefingItem {
  const interrupted = run.status === 'paused'
  return {
    id: `run:${run.id}`,
    kind: 'failed',
    projectId: workItem.projectId,
    title: workItem.name,
    detail: `${runStageNames[stage]} ${interrupted ? 'was interrupted' : 'failed'}`,
    since: interrupted ? (conversation?.updatedAt ?? null) : run.finishedAt,
    link: conversation ? conversationTab(conversation) : workItemTab(workItem.id)
  }
}

/**
 * When a Run last failed on a day. A retry continues the same Run, so the timeline keeps its
 * earlier failures. A Review that a restart ended has no entry there.
 */
function lastFailure({ timeline }: WorkItem, run: Run, day: string): string | null {
  const recorded = timeline.findLast(
    (entry) =>
      entry.type === 'implementation_error' &&
      entry.payload.terminal &&
      entry.agentRunId === run.id &&
      localDay(entry.timestamp) === day
  )
  if (recorded) return recorded.timestamp
  return run.status === 'failed' && run.finishedAt && localDay(run.finishedAt) === day
    ? run.finishedAt
    : null
}

/** Runs that failed on a day, once each. A failure that is still open is an action instead. */
export function settledRunItems(
  workItem: WorkItem,
  day: string,
  conversations: ConversationSummary[]
): BriefingItem[] {
  const open = workItem.archivedAt ? null : openStoppedRun(workItem)
  const openSince = open?.run.finishedAt
  const stages: [RunStage, Run[]][] = [
    ['implementation', workItem.implementationRuns],
    ['review', workItem.reviewRuns]
  ]
  return stages.flatMap(([stage, runs]) =>
    runs.flatMap((run) => {
      const since = lastFailure(workItem, run, day)
      if (!since || (open?.run.id === run.id && openSince && localDay(openSince) === day)) return []
      const failed: StoppedRun = { stage, run: { ...run, status: 'failed', finishedAt: since } }
      return [stoppedRunItem(failed, workItem, stageConversation(workItem, stage, conversations))]
    })
  )
}
