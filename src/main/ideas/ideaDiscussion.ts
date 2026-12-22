import type { ConversationRecord } from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'

export const discussionBusyMessage = 'Wait for the Idea discussion to finish before drafting.'

/** The saved Conversations in which an Idea is discussed. */
export function discussionRecords(state: PersistedAppState, idea: Idea): ConversationRecord[] {
  return state.conversations.filter(({ id }) => idea.conversationIds.includes(id))
}

/** Whether an Idea and its discussion are still what something was generated from. */
export function discussionIsUnchanged(
  state: PersistedAppState,
  idea: Idea,
  records: ConversationRecord[]
): boolean {
  return (
    JSON.stringify(state.ideas.find(({ id }) => id === idea.id)) === JSON.stringify(idea) &&
    JSON.stringify(discussionRecords(state, idea)) === JSON.stringify(records)
  )
}
