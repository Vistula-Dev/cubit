import type { AttentionEntry } from '../../../../shared/attention.ts'
import { type ConversationSummary } from '../../../../shared/conversations.ts'

export type ConversationCountKind = 'waitingForPermission' | 'failed' | 'unread'
export type ConversationFilter = ConversationCountKind | 'archived'

export interface SidebarConversationState {
  waitingForPermission: boolean
  failed: boolean
  working: boolean
  unread: boolean
}

export interface ProjectConversationCounts {
  waitingForPermission: number
  failed: number
  unread: number
}

export const conversationCountOrder: readonly ConversationCountKind[] = [
  'waitingForPermission',
  'failed',
  'unread'
]

export const conversationFilterOrder: readonly ConversationFilter[] = [
  ...conversationCountOrder,
  'archived'
]

export const conversationStateLabels: Record<ConversationFilter, string> = {
  waitingForPermission: 'Waiting for permission',
  failed: 'Failed',
  unread: 'Unread',
  archived: 'Archived'
}

/** A Conversation with the failure that the Inbox lists for it. */
export interface SidebarConversation extends ConversationSummary {
  failed?: boolean
}

/** Marks the Conversations whose failure the Inbox lists. The others stay the same objects. */
export function markFailed(
  conversations: ConversationSummary[],
  entries: readonly AttentionEntry[]
): SidebarConversation[] {
  const failed = new Set(
    entries.flatMap(({ kind, source }) =>
      (kind === 'failedRun' || kind === 'failedTurn') && source.conversationId
        ? [source.conversationId]
        : []
    )
  )
  return failed.size
    ? conversations.map((conversation) =>
        failed.has(conversation.id) ? { ...conversation, failed: true } : conversation
      )
    : conversations
}

export function avatarTextColor(color: string): string {
  const hex = color.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1]
  if (!hex) return 'var(--color-foreground)'
  const channels =
    hex.length === 3
      ? [...hex].map((digit) => parseInt(digit, 16) * 17)
      : [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16))
  const brightness = (channels[0] * 299 + channels[1] * 587 + channels[2] * 114) / 1000
  return brightness > 150
    ? 'light-dark(var(--color-foreground), var(--color-background))'
    : 'var(--color-on-accent)'
}

export function latestMessage(conversation: SidebarConversation): string | null {
  return conversation.latestMessageId
}

export function getConversationState(
  conversation: SidebarConversation,
  seenMessageId?: string
): SidebarConversationState {
  const messageId = latestMessage(conversation)
  const working = conversation.status === 'active' || conversation.status === 'starting'
  return {
    waitingForPermission: conversation.pendingPermission,
    // A retry that works shows that instead, as the note of its Inbox entry does.
    failed: !!conversation.failed && !working,
    working,
    unread: Boolean(messageId && messageId !== seenMessageId)
  }
}

export function countConversationStates(
  conversations: SidebarConversation[],
  seen: Record<string, string>
): ProjectConversationCounts {
  const counts: ProjectConversationCounts = {
    waitingForPermission: 0,
    failed: 0,
    unread: 0
  }
  for (const conversation of conversations) {
    if (conversation.archivedAt) continue
    const state = getConversationState(conversation, seen[conversation.id])
    if (state.waitingForPermission) counts.waitingForPermission++
    if (state.failed) counts.failed++
    if (state.unread) counts.unread++
  }
  return counts
}

export function hasProjectConversationCounts(counts: ProjectConversationCounts): boolean {
  return counts.waitingForPermission > 0 || counts.failed > 0 || counts.unread > 0
}

/** Archived Conversations appear only under their own filter. */
export function matchesConversationFilter(
  conversation: SidebarConversation,
  filter: ConversationFilter | null,
  seenMessageId?: string
): boolean {
  if (filter === 'archived') return Boolean(conversation.archivedAt)
  if (conversation.archivedAt) return false
  if (!filter) return true
  return getConversationState(conversation, seenMessageId)[filter]
}

function activityTime(updatedAt: string): number {
  const parsed = Date.parse(updatedAt)
  return Number.isNaN(parsed) ? 0 : parsed
}

/** Orders Conversations by last activity, newest first, identically across windows. */
export function sortConversations(conversations: SidebarConversation[]): SidebarConversation[] {
  return [...conversations].sort(
    (a, b) =>
      activityTime(b.updatedAt) - activityTime(a.updatedAt) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      b.id.localeCompare(a.id)
  )
}

export function filterConversations(
  conversations: SidebarConversation[],
  filter: ConversationFilter | null,
  seen: Record<string, string>
): SidebarConversation[] {
  return sortConversations(
    conversations.filter((conversation) =>
      matchesConversationFilter(conversation, filter, seen[conversation.id])
    )
  )
}
