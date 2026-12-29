import {
  isConversationTurnActive,
  type Conversation,
  type ConversationRecord
} from '../../shared/conversations.ts'

/** Work Item Conversations that are not bound to a later Stage belong to Planning. */
export function isPlanningConversation({ purpose }: Pick<ConversationRecord, 'purpose'>): boolean {
  return purpose !== 'implementation' && purpose !== 'review'
}

/** Marks an active Turn interrupted and holds any waiting queued messages after a restart. */
export function recoverRecord(record: ConversationRecord): ConversationRecord {
  const turn = record.turns.at(-1)
  const activeTurn = Boolean(turn && isConversationTurnActive(turn))
  const hasUnheldQueue = record.queuedMessages.some((message) => message.holdReason === null)
  if (!activeTurn && !hasUnheldQueue) return record
  const updatedAt = new Date().toISOString()
  const error = 'Conversation Turn interrupted by application restart.'
  return {
    ...record,
    ...(activeTurn && turn
      ? {
          turns: record.turns.map((candidate) =>
            candidate.id === turn.id
              ? { ...candidate, status: 'interrupted' as const, error, updatedAt }
              : candidate
          ),
          status: 'interrupted' as const,
          error
        }
      : {}),
    ...(hasUnheldQueue
      ? {
          queuedMessages: record.queuedMessages.map((message) =>
            message.holdReason === null
              ? {
                  ...message,
                  holdReason: 'restarted' as const,
                  holdDetail: 'Queue held after Cubit restarted.'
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
      ...(turn.diff ? { diff: turn.diff } : {}),
      createdAt: turn.createdAt,
      updatedAt: turn.updatedAt
    }))
  }
}
