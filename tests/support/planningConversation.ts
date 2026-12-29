import type { ConversationRecord } from '../../src/shared/conversations.ts'

/** The saved planning Conversation of a Work Item in which nothing has been said yet. */
export function planningConversation(workItem: {
  id: string
  projectId: string
  name: string
}): ConversationRecord {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    projectId: workItem.projectId,
    title: workItem.name,
    titleIsCustom: true,
    turns: [],
    earlierAttempts: [],
    selectedTurnId: null,
    status: 'idle',
    error: null,
    createdAt: now,
    updatedAt: now,
    provider: { threadId: null, turnId: null },
    target: null,
    workItemId: workItem.id,
    purpose: 'planning',
    queuedMessages: []
  }
}
