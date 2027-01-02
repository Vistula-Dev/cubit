import type { Conversation } from '../../../../../shared/conversations'
import type { Idea } from '../../../../../shared/ideas/ideas'

export function discussionName(id: string, idea: Idea, conversations: Conversation[]): string {
  const index = idea.conversationIds.indexOf(id)
  return index === 0
    ? 'Main discussion'
    : (conversations.find((conversation) => conversation.id === id)?.title ??
        `Research chat ${index}`)
}
