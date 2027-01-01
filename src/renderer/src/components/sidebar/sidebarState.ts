import { type ConversationSummary } from '../../../../shared/conversations.ts'
import type { DraftSummary } from '../../../../shared/drafts.ts'
import type { WorkbenchWindowSummary } from '../../../../shared/workbenchWindows.ts'
import { isKeptView } from '../workbench/KeptViews.ts'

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

export function latestMessage(conversation: ConversationSummary): string | null {
  return conversation.latestMessageId
}

export function getConversationState(
  conversation: ConversationSummary,
  seenMessageId?: string
): SidebarConversationState {
  const messageId = latestMessage(conversation)
  return {
    waitingForPermission: conversation.pendingPermission,
    failed: conversation.status === 'failed',
    working: conversation.status === 'active' || conversation.status === 'starting',
    unread: Boolean(messageId && messageId !== seenMessageId)
  }
}

function sortedIds(ids: string[]): string[] {
  return [...new Set(ids)].sort()
}

/** The Conversations with an unsent message in an open view of any window. */
export function unsentInWindows(windows: WorkbenchWindowSummary[]): string[] {
  return sortedIds(
    windows.flatMap(({ records }) =>
      records.flatMap(({ kind, entityId, unsent }) =>
        kind === 'conversation' && unsent && entityId ? [entityId] : []
      )
    )
  )
}

/** The Conversations with an unsent message in a view that was closed. */
export function unsentInKeptViews(drafts: DraftSummary[]): string[] {
  return sortedIds(
    drafts.flatMap((draft) =>
      isKeptView(draft) && draft.conversationId ? [draft.conversationId] : []
    )
  )
}

export function countConversationStates(
  conversations: ConversationSummary[],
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
  conversation: ConversationSummary,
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
export function sortConversations(conversations: ConversationSummary[]): ConversationSummary[] {
  return [...conversations].sort(
    (a, b) =>
      activityTime(b.updatedAt) - activityTime(a.updatedAt) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      b.id.localeCompare(a.id)
  )
}

export function filterConversations(
  conversations: ConversationSummary[],
  filter: ConversationFilter | null,
  seen: Record<string, string>
): ConversationSummary[] {
  return sortConversations(
    conversations.filter((conversation) =>
      matchesConversationFilter(conversation, filter, seen[conversation.id])
    )
  )
}
