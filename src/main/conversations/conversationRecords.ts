import {
  isConversationTurnActive,
  type Conversation,
  type ConversationRecord,
  type ConversationTurn,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'

/** Work Item Conversations that are not bound to a later Stage belong to Planning. */
export function isPlanningConversation({ purpose }: Pick<ConversationRecord, 'purpose'>): boolean {
  return purpose !== 'implementation' && purpose !== 'review'
}

/** Marks a Turn that was running when the application closed as interrupted. */
export function recoverRecord(record: ConversationRecord): ConversationRecord {
  const turn = record.turns.at(-1)
  if (!turn || !isConversationTurnActive(turn)) return record
  const updatedAt = new Date().toISOString()
  const error = 'Conversation Turn interrupted by application restart.'
  return {
    ...record,
    turns: record.turns.map((candidate) =>
      candidate.id === turn.id
        ? { ...candidate, status: 'interrupted', error, updatedAt }
        : candidate
    ),
    status: 'interrupted',
    error,
    updatedAt
  }
}

/** A record whose next Turn starts a new session, because the old one had another context. */
export function withoutProviderSession(record: ConversationRecord): ConversationRecord {
  return { ...record, provider: { threadId: null, turnId: null } }
}

/** Finds a Turn in either the active Conversation or one of its earlier attempts. */
export function findConversationTurn<T extends { id: string }>(
  conversation: { turns: readonly T[]; earlierAttempts?: readonly { turns: readonly T[] }[] },
  turnId: string
): T | undefined {
  const active = conversation.turns.find(({ id }) => id === turnId)
  if (active) return active
  for (const attempt of conversation.earlierAttempts ?? []) {
    const archived = attempt.turns.find(({ id }) => id === turnId)
    if (archived) return archived
  }
  return undefined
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
