import type { ConversationSummary } from '../../../shared/conversations.ts'
import { getKanbanColumn } from './kanban.ts'

export type WorkItemConversationPurpose = 'planning' | 'implementation' | 'review'

/** Returns the stage purpose of a Work Item Conversation, or null for Project/Idea ones. */
export function workItemConversationPurpose(
  conversation: Pick<ConversationSummary, 'workItemId' | 'purpose'>
): WorkItemConversationPurpose | null {
  if (!conversation.workItemId) return null
  if (conversation.purpose === 'implementation' || conversation.purpose === 'review')
    return conversation.purpose
  return 'planning'
}

export function conversationPurposeColor(purpose: WorkItemConversationPurpose): string {
  switch (purpose) {
    case 'planning':
      return getKanbanColumn('planning').color
    case 'implementation':
      return getKanbanColumn('implementing').color
    case 'review':
      return getKanbanColumn('review').color
  }
}
