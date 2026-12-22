import { isConversationTurnActive, type Conversation } from '../../../../shared/conversations.ts'

export type SidebarConversationState = 'attention' | 'working' | 'unread'

export function avatarTextColor(color: string): string {
  const hex = color.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1]
  if (!hex) return 'var(--color-foreground)'
  const channels =
    hex.length === 3
      ? [...hex].map((digit) => parseInt(digit, 16) * 17)
      : [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16))
  const brightness = (channels[0] * 299 + channels[1] * 587 + channels[2] * 114) / 1000
  return brightness > 150 ? 'var(--color-background)' : 'var(--color-foreground)'
}

export function latestMessage(conversation: Conversation): string | null {
  return conversation.turns.flatMap(({ messages }) => messages).at(-1)?.id ?? null
}

export function needsAttention(conversation: Conversation): boolean {
  return (
    conversation.status === 'failed' ||
    conversation.turns.some(({ activities }) =>
      activities.some(({ type, status }) => type === 'permission' && status === 'pending')
    )
  )
}

export function getConversationState(
  conversation: Conversation,
  seenMessageId?: string
): SidebarConversationState | null {
  if (needsAttention(conversation)) return 'attention'
  if (isConversationTurnActive(conversation.turns.at(-1))) return 'working'
  const messageId = latestMessage(conversation)
  return messageId && messageId !== seenMessageId ? 'unread' : null
}

export function matchesConversation(conversation: Conversation, query: string): boolean {
  const matches = (value: string): boolean => value.toLocaleLowerCase().includes(query)
  return (
    matches(conversation.title) ||
    conversation.turns.some(({ messages }) => messages.some(({ content }) => matches(content)))
  )
}
