import { type ConversationSummary } from '../../../../shared/conversations.ts'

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

export function latestMessage(conversation: ConversationSummary): string | null {
  return conversation.latestMessageId
}
export function needsAttention(conversation: ConversationSummary): boolean {
  return conversation.status === 'failed' || conversation.pendingPermission
}

export function getConversationState(
  conversation: ConversationSummary,
  seenMessageId?: string
): SidebarConversationState | null {
  if (needsAttention(conversation)) return 'attention'
  if (conversation.status === 'active' || conversation.status === 'starting') return 'working'
  const messageId = latestMessage(conversation)
  return messageId && messageId !== seenMessageId ? 'unread' : null
}
