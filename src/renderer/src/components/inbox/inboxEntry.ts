import type { AttentionEntry } from '../../../../shared/attention'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { Place } from '../../../../shared/place'
import type { TabContent } from '../../models/workbenchTabs'
import type { ConversationFilter } from '../sidebar/sidebarState'

/** What a click opens: an exact place, or a tab when no place applies. */
export type TabLink = { kind: 'place'; place: Place } | { kind: 'tab'; content: TabContent }

const minuteMs = 60_000
const hourMs = 60 * minuteMs
const dayMs = 24 * hourMs

/** Formats how long an Inbox entry has waited as a short relative duration. */
export function formatWaitingTime(since: string, now = Date.now()): string {
  const started = Date.parse(since)
  if (Number.isNaN(started)) return 'just now'
  const elapsed = now - started
  if (elapsed < minuteMs) return 'just now'
  if (elapsed < hourMs) return `${Math.floor(elapsed / minuteMs)}m`
  if (elapsed < dayMs) return `${Math.floor(elapsed / hourMs)}h`
  return `${Math.floor(elapsed / dayMs)}d`
}

/** The Conversation list state whose symbol an entry shares, or null for one that only waits. */
export function inboxEntryState({
  kind,
  group,
  source
}: Pick<AttentionEntry, 'kind' | 'group' | 'source'>): ConversationFilter | null {
  if (kind === 'permission') return 'waitingForPermission'
  if (kind.startsWith('failed')) return 'failed'
  return group === 'needsAttention' && source.conversationId ? 'unread' : null
}

/** Accessible label for the sidebar bell, including the open entry count when non-zero. */
export function inboxBellLabel(count: number): string {
  return count > 0 ? `Inbox, ${count} open` : 'Inbox'
}

/** Splits entries into the visible popover preview and the number left out. */
export function inboxPopoverSlice(
  entries: readonly AttentionEntry[],
  limit = 5
): { visible: AttentionEntry[]; overflow: number } {
  const visible = entries.slice(0, limit)
  return { visible, overflow: Math.max(0, entries.length - visible.length) }
}

/** Resolves the Work Item or Idea name for an entry, falling back to its title. */
export function inboxEntrySubject(
  entry: AttentionEntry,
  names: { workItems: ReadonlyMap<string, string>; ideas: ReadonlyMap<string, string> }
): string {
  if (entry.source.workItemId) return names.workItems.get(entry.source.workItemId) ?? entry.title
  if (entry.source.ideaId) return names.ideas.get(entry.source.ideaId) ?? entry.title
  return entry.title
}

/** Exact place for an entry when its source identifies a target supported by useOpenPlace. */
export function inboxEntryPlace(entry: AttentionEntry): Place | null {
  const { conversationId, turnId, activityId, workItemId, checkId } = entry.source
  if (conversationId && turnId && activityId) {
    return {
      kind: entry.kind === 'permission' ? 'request' : 'activity',
      conversationId,
      turnId,
      activityId
    }
  }
  if (workItemId && checkId) {
    return { kind: 'check', workItemId, checkId }
  }
  return null
}

/** Fallback tab content for an entry when no finer-grained Place applies. */
export function inboxEntryTarget(
  entry: AttentionEntry,
  ideaIdsByConversation: ReadonlyMap<string, string>
): TabContent | null {
  const { conversationId, workItemId, ideaId } = entry.source
  if (conversationId) {
    const owningIdeaId = ideaIdsByConversation.get(conversationId)
    if (owningIdeaId) return { kind: 'idea', entityId: owningIdeaId }
    return { kind: 'conversation', entityId: conversationId, projectId: entry.projectId }
  }
  if (workItemId) return { kind: 'workItem', entityId: workItemId }
  if (ideaId) return { kind: 'idea', entityId: ideaId }
  if (entry.projectId) return { kind: 'project', entityId: entry.projectId }
  return null
}

/** The Idea that owns each Conversation. */
export function ideaIdsByConversation(
  ideas: readonly Pick<Idea, 'id' | 'conversationIds'>[]
): Map<string, string> {
  return new Map(
    ideas.flatMap(({ id, conversationIds }) =>
      conversationIds.map((conversationId): [string, string] => [conversationId, id])
    )
  )
}

/** What an entry opens, or null when its source is not known. */
export function inboxEntryLink(
  entry: AttentionEntry,
  ideasByConversation: ReadonlyMap<string, string>
): TabLink | null {
  const place = inboxEntryPlace(entry)
  if (place) return { kind: 'place', place }
  const content = inboxEntryTarget(entry, ideasByConversation)
  return content && { kind: 'tab', content }
}
