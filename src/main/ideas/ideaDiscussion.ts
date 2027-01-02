import type { ConversationRecord } from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'

export const discussionBusyMessage = 'Wait for the Idea discussion to finish before drafting.'

/** The saved Conversations in which an Idea is discussed. */
export function discussionRecords(state: PersistedAppState, idea: Idea): ConversationRecord[] {
  return state.conversations.filter(({ id }) => idea.conversationIds.includes(id))
}

/**
 * Whether an Idea and the discussions that something was generated from are still the same. Every
 * change dates them, and a new discussion dates the Idea.
 */
export function discussionIsUnchanged(
  state: PersistedAppState,
  idea: Idea,
  records: ConversationRecord[]
): boolean {
  const current = new Map(state.conversations.map((record) => [record.id, record.updatedAt]))
  return (
    state.ideas.find(({ id }) => id === idea.id)?.updatedAt === idea.updatedAt &&
    records.every(({ id, updatedAt }) => current.get(id) === updatedAt)
  )
}
