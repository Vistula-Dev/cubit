import {
  discussionContextOf,
  isNarrowerContext,
  type DiscussionContext
} from '../../shared/ideas/discussionContext.ts'
import { elapsedWork } from '../../shared/turnTiming.ts'
import {
  isConversationTurnActive,
  queueHoldMessages,
  steeredMessages,
  type Conversation,
  type ConversationMessage,
  type ConversationRecord,
  type ConversationTurn,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'

/** Work Item Conversations that are not bound to a later Stage belong to Planning. */
export function isPlanningConversation({ purpose }: Pick<ConversationRecord, 'purpose'>): boolean {
  return purpose !== 'implementation' && purpose !== 'review'
}

/**
 * Marks a Turn that was still running in the saved state as interrupted, and holds any waiting
 * queued messages after a restart. Quitting saves how each Turn ended, so only an unexpected end
 * of the application leaves an active Turn.
 */
export function recoverRecord(record: ConversationRecord): ConversationRecord {
  const turn = record.turns.at(-1)
  const activeTurn = Boolean(turn && isConversationTurnActive(turn))
  const hasUnheldQueue = record.queuedMessages.some((message) => message.holdReason === null)
  if (!activeTurn && !hasUnheldQueue) return record
  const updatedAt = new Date().toISOString()
  // Discussions, which have no Project, and Planning never write files.
  const readOnly =
    record.projectId === null || (record.workItemId !== null && isPlanningConversation(record))
  return {
    ...record,
    ...(activeTurn && turn
      ? {
          provider:
            record.provider.replayHistory === true &&
            record.provider.threadId &&
            record.provider.turnId
              ? { ...record.provider, replayHistory: false }
              : record.provider,
          turns: record.turns.map((candidate) =>
            candidate.id === turn.id
              ? {
                  ...candidate,
                  ...(candidate.timing
                    ? {
                        timing: {
                          elapsedMs: elapsedWork(candidate.timing, Date.parse(candidate.updatedAt)),
                          runningSince: null
                        }
                      }
                    : {}),
                  status: 'interrupted' as const,
                  endedBy: 'crash' as const,
                  ...(readOnly ? { diff: '' } : {}),
                  activities: candidate.activities.map((activity) =>
                    activity.status === 'pending'
                      ? { ...activity, status: 'expired' as const, updatedAt }
                      : activity
                  ),
                  updatedAt
                }
              : candidate
          ),
          status: 'interrupted' as const
        }
      : {}),
    ...(hasUnheldQueue
      ? {
          queuedMessages: record.queuedMessages.map((message) =>
            message.holdReason === null
              ? {
                  ...message,
                  holdReason: 'restarted' as const,
                  holdDetail: queueHoldMessages.restarted
                }
              : message
          )
        }
      : {}),
    updatedAt
  }
}

/** A record whose next Turn starts a new session, because the old one had another context. */
export function withoutProviderSession(
  record: ConversationRecord,
  retainHistory: boolean
): ConversationRecord {
  const exclude = (turn: ConversationTurnRecord): ConversationTurnRecord => ({
    ...turn,
    excludedFromContinuation: true
  })
  return {
    ...record,
    provider: { threadId: null, turnId: null },
    turns: retainHistory ? record.turns : record.turns.map(exclude),
    earlierAttempts: retainHistory
      ? record.earlierAttempts
      : record.earlierAttempts.map((attempt) => ({ ...attempt, turns: attempt.turns.map(exclude) }))
  }
}

/**
 * A discussion with another context. A session that knows more than the new context permits, or that
 * works in another directory, is replaced. A narrower one gets the earlier messages only if asked.
 */
export function withDiscussionContext(
  record: ConversationRecord,
  context: DiscussionContext,
  keepMessages: boolean
): ConversationRecord {
  const previous = discussionContextOf(record)
  const changed = { ...record, discussionContext: context }
  const narrower = isNarrowerContext(context, previous)
  if (!narrower && context.project === previous.project) return changed
  const renewed = withoutProviderSession(changed, true)
  return narrower && !keepMessages
    ? { ...renewed, turns: renewed.turns.map((turn) => ({ ...turn, excludedFromSession: true })) }
    : renewed
}

/** The Turn or steered message with this id, in the active Turns or an earlier attempt. */
export function findAttachmentOwner(
  { turns, earlierAttempts }: Pick<Conversation, 'turns' | 'earlierAttempts'>,
  id: string
): Pick<ConversationMessage, 'attachmentNames' | 'attachmentMimeTypes'> | undefined {
  return [...turns, ...earlierAttempts.flatMap((attempt) => attempt.turns)]
    .flatMap((turn) => [turn, ...steeredMessages(turn)])
    .find((owner) => owner.id === id)
}

/** The Turn with this id, in the active Turns or an earlier attempt. */
export function findConversationTurn(
  { turns, earlierAttempts }: Pick<Conversation, 'turns' | 'earlierAttempts'>,
  turnId: string
): ConversationTurn | undefined {
  return [...turns, ...earlierAttempts.flatMap((attempt) => attempt.turns)].find(
    ({ id }) => id === turnId
  )
}

export function replaceRecord(
  conversations: ConversationRecord[],
  changed: ConversationRecord
): ConversationRecord[] {
  return conversations.some(({ id }) => id === changed.id)
    ? conversations.map((record) => (record.id === changed.id ? changed : record))
    : [...conversations, changed]
}

function toTurnRecord(turn: ConversationTurn): ConversationTurnRecord {
  return {
    id: turn.id,
    messages: turn.messages,
    citations: turn.citations,
    activities: turn.activities,
    promptOrigin: turn.promptOrigin,
    ...(turn.permission ? { permission: turn.permission } : {}),
    attachmentNames: turn.attachmentNames,
    attachmentMimeTypes: turn.attachmentMimeTypes,
    ...(turn.timing ? { timing: turn.timing } : {}),
    runId: turn.runId,
    ...(turn.startsContext ? { startsContext: true } : {}),
    ...(turn.excludedFromContinuation ? { excludedFromContinuation: true } : {}),
    ...(turn.excludedFromSession ? { excludedFromSession: true } : {}),
    status: turn.status,
    error: turn.error,
    ...(turn.implementationPlan ? { implementationPlan: turn.implementationPlan } : {}),
    ...(turn.method ? { method: turn.method } : {}),
    ...(turn.executionInput ? { executionInput: turn.executionInput } : {}),
    ...(turn.researchBaseline !== undefined ? { researchBaseline: turn.researchBaseline } : {}),
    ...(turn.endedBy ? { endedBy: turn.endedBy } : {}),
    ...(turn.diff !== undefined ? { diff: turn.diff } : {}),
    createdAt: turn.createdAt,
    updatedAt: turn.updatedAt
  }
}

/** Drops the fields that are derived when a Conversation is shown. */
export function toRecord(conversation: Conversation): ConversationRecord {
  const {
    implementationRun: _run,
    reviewRun: _reviewRun,
    methodRestartAvailable: _restartAvailable,
    streamRevision: _streamRevision,
    ...record
  } = conversation
  void [_run, _reviewRun, _restartAvailable, _streamRevision]
  return {
    ...record,
    turns: conversation.turns.map(toTurnRecord),
    earlierAttempts: conversation.earlierAttempts.map((attempt) => ({
      ...attempt,
      turns: attempt.turns.map(toTurnRecord)
    }))
  }
}
