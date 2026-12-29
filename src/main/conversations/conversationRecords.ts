import {
  isConversationTurnActive,
  queueHoldMessages,
  type Conversation,
  type ConversationRecord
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
          turns: record.turns.map((candidate) =>
            candidate.id === turn.id
              ? {
                  ...candidate,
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
export function withoutProviderSession(record: ConversationRecord): ConversationRecord {
  return { ...record, provider: { threadId: null, turnId: null } }
}

export function replaceRecord(
  conversations: ConversationRecord[],
  changed: ConversationRecord
): ConversationRecord[] {
  return conversations.some(({ id }) => id === changed.id)
    ? conversations.map((record) => (record.id === changed.id ? changed : record))
    : [...conversations, changed]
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
    turns: conversation.turns.map((turn) => ({
      id: turn.id,
      messages: turn.messages,
      citations: turn.citations,
      activities: turn.activities,
      promptOrigin: turn.promptOrigin,
      attachmentNames: turn.attachmentNames,
      attachmentMimeTypes: turn.attachmentMimeTypes,
      runId: turn.runId,
      status: turn.status,
      error: turn.error,
      ...(turn.implementationPlan ? { implementationPlan: turn.implementationPlan } : {}),
      ...(turn.method ? { method: turn.method } : {}),
      ...(turn.executionInput ? { executionInput: turn.executionInput } : {}),
      ...(turn.endedBy ? { endedBy: turn.endedBy } : {}),
      ...(turn.diff !== undefined ? { diff: turn.diff } : {}),
      createdAt: turn.createdAt,
      updatedAt: turn.updatedAt
    }))
  }
}
