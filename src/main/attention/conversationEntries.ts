import type { AttentionEntry } from '../../shared/attention.ts'
import {
  interruptedByExit,
  type ConversationRecord,
  type ConversationTurnRecord,
  type TurnEnd
} from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import type { WorkItemTimelineEntry } from '../../shared/workItems/workItemTimeline.ts'
import type { PersistedAppState, PersistenceService } from '../persistence/PersistenceService.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { attentionReason } from './attentionReason.ts'
import type { AttentionSourceReader } from './AttentionRegistry.ts'

interface Failure {
  at: string
  reason: string
}

const runStages = {
  implementing: { label: 'Implementation', purpose: 'implementation', runs: 'implementationRuns' },
  review: { label: 'Review', purpose: 'review', runs: 'reviewRuns' }
} as const
type RunStage = (typeof runStages)[keyof typeof runStages]

/** Entries that begin a Stage, so that failures from before them no longer count. */
const stageStarts: ReadonlySet<WorkItemTimelineEntry['type']> = new Set([
  'moved_to_draft',
  'moved_to_planning',
  'moved_to_implementing',
  'moved_to_review',
  'moved_to_complete',
  'implementation_accepted',
  'task_completed'
])

const exits: Partial<Record<TurnEnd, string>> = {
  quit: 'when Cubit quit',
  restart: 'when Cubit restarted',
  crash: 'because Cubit ended unexpectedly'
}

function latestOf(failures: Failure[]): Failure | undefined {
  return failures.reduce<Failure | undefined>(
    (latest, failure) => (latest && latest.at > failure.at ? latest : failure),
    undefined
  )
}

function terminalErrors(item: WorkItemData, label: string, runIds: ReadonlySet<string>): Failure[] {
  return item.timeline.flatMap((entry) =>
    entry.type === 'implementation_error' &&
    entry.payload.terminal &&
    entry.agentRunId &&
    runIds.has(entry.agentRunId)
      ? [{ at: entry.timestamp, reason: `${label} failed: ${entry.payload.message}` }]
      : []
  )
}

function turnFailure(turn: ConversationTurnRecord, label: string): Failure[] {
  const { status, endedBy, error, updatedAt: at } = turn
  if (status === 'failed')
    return [{ at, reason: `${label} failed: ${error ?? 'The last Turn failed.'}` }]
  if (!interruptedByExit(turn)) return []
  const exit = (endedBy && exits[endedBy]) ?? 'because the agent exited'
  return [{ at, reason: `${label} was interrupted ${exit}.` }]
}

/** When the current attempt at a Stage began, counting a return to an earlier saved version. */
function stageStart(item: WorkItemData, conversation?: ConversationRecord): string {
  const entered = item.timeline.findLast(({ type }) => stageStarts.has(type))?.timestamp ?? ''
  const wentBack = conversation?.earlierAttempts.at(-1)?.createdAt ?? ''
  return entered > wentBack ? entered : wentBack
}

/**
 * The failure that the latest Run of a Stage has not resolved yet. A retry reuses or replaces the
 * Run, so its status alone does not say that an earlier attempt failed.
 */
function unresolvedFailure(
  item: WorkItemData,
  { label, runs }: RunStage,
  conversation?: ConversationRecord
): Failure | null {
  const latest = item[runs].at(-1)
  if (!latest || latest.status === 'completed') return null
  const runIds = new Set(item[runs].map(({ id }) => id))
  const turns = (conversation?.turns ?? []).filter(({ runId }) => runId && runIds.has(runId))
  const start = stageStart(item, conversation)
  const failures = [
    ...turns.flatMap((turn) => turnFailure(turn, label)),
    ...terminalErrors(item, label, runIds)
  ].filter(({ at }) => at > start)
  // Going back to a version saved on a failed Turn makes that older failure the current one again.
  const last = turns.at(-1)
  if (last?.runId === latest.id && (latest.status === 'failed' || latest.status === 'paused'))
    failures.unshift(...turnFailure(last, label))
  const failure = latestOf(failures)
  if (!failure) return null
  const resolved = turns.some(
    ({ status, createdAt }) => status === 'completed' && createdAt >= failure.at
  )
  return resolved ? null : failure
}

function failedRun(
  item: WorkItemData,
  conversations: readonly ConversationRecord[]
): AttentionEntry[] {
  if (item.archivedAt) return []
  const lifecycle = getWorkItemLifecycle(item.timeline, item.implementationRuns)
  if (lifecycle !== 'implementing' && lifecycle !== 'review') return []
  const stage = runStages[lifecycle]
  const conversation = conversations.find(
    ({ workItemId, purpose }) => workItemId === item.id && purpose === stage.purpose
  )
  const failure = unresolvedFailure(item, stage, conversation)
  if (!failure) return []
  const status = item[stage.runs].at(-1)?.status
  return [
    {
      id: `failedRun:${item.id}`,
      kind: 'failedRun',
      group: 'needsAttention',
      title: item.name,
      reason: attentionReason(failure.reason),
      note: status === 'starting' || status === 'active' ? 'Retry is running' : null,
      actionLabel: 'Open Conversation',
      projectId: item.projectId,
      since: failure.at,
      source: {
        workItemId: item.id,
        ...(conversation ? { conversationId: conversation.id } : {})
      }
    }
  ]
}

/** Whether the Work Item left Planning, or ended, after this Turn. */
function planningIsOver(item: WorkItemData, turn: ConversationTurnRecord): boolean {
  return (
    !!item.archivedAt ||
    item.timeline.some(
      ({ type, timestamp }) =>
        (stageStarts.has(type) || type === 'implementation_plan_accepted') &&
        timestamp > turn.updatedAt
    )
  )
}

function failedTurn(
  conversation: ConversationRecord,
  { ideas, workItems }: PersistedAppState
): AttentionEntry[] {
  const turn = conversation.turns.at(-1)
  // The history of a generation from an Idea cannot be continued, so nothing could resolve it.
  if (turn?.status !== 'failed' || turn.runId || conversation.archivedAt) return []
  if (conversation.sourceIdeaId) return []
  const item = workItems.find(({ id }) => id === conversation.workItemId)
  if (item && planningIsOver(item, turn)) return []
  const idea = ideas.find(({ conversationIds }) => conversationIds.includes(conversation.id))
  if (idea?.archived) return []
  const reason = turn.error ?? 'The last Turn failed.'
  const message = turn.messages.at(0)
  return [
    {
      id: `failedTurn:${conversation.id}`,
      kind: 'failedTurn',
      group: 'needsAttention',
      title: conversation.title,
      reason: attentionReason(item ? `Planning failed: ${reason}` : reason),
      note: null,
      actionLabel: 'Open Conversation',
      projectId: conversation.projectId,
      since: turn.updatedAt,
      source: {
        conversationId: conversation.id,
        ...(message ? { turnId: turn.id, messageId: message.id } : {}),
        ...(item ? { workItemId: item.id } : {}),
        ...(idea ? { ideaId: idea.id } : {})
      }
    }
  ]
}

/**
 * Derives one attention entry for each Work Item whose latest Run failed or was interrupted by an
 * exit, and for each Conversation without a Run whose last Turn failed.
 */
export function conversationEntries(
  persistence: Pick<PersistenceService, 'cachedState'>
): AttentionSourceReader {
  return () => {
    const state = persistence.cachedState()
    if (!state) throw new UserFacingError('Saved state could not be read.')
    return [
      ...state.workItems.flatMap((item) => failedRun(item, state.conversations)),
      ...state.conversations.flatMap((conversation) => failedTurn(conversation, state))
    ]
  }
}
