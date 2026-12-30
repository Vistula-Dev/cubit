import type { ConversationSummary } from '../../../../shared/conversations'

/** Drops Conversations whose Project or Work Item was deleted, which the main process does not announce. */
export function ownedConversations(
  conversations: ConversationSummary[],
  projects: { id: string }[],
  workItems: { id: string }[]
): ConversationSummary[] {
  const projectIds = new Set(projects.map(({ id }) => id))
  const workItemIds = new Set(workItems.map(({ id }) => id))
  return conversations.filter(
    ({ projectId, workItemId }) =>
      (!projectId || projectIds.has(projectId)) && (!workItemId || workItemIds.has(workItemId))
  )
}
