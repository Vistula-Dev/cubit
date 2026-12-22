import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'
import { useWorkbenchRecords } from '../workbench/workbenchRecordsContext'

/** The current state of a Conversation that was read earlier, with its Work Item. */
export function useLiveConversation<Snapshot extends Conversation | null>(
  snapshot: Snapshot
): { conversation: Snapshot | Conversation; workItem: WorkItem | null } {
  const { conversations, workItems } = useWorkbenchRecords()
  const conversation: Snapshot | Conversation =
    conversations.find(({ id }) => id === snapshot?.id) ?? snapshot
  const workItem = workItems.find(({ id }) => id === conversation?.workItemId) ?? null
  return { conversation, workItem }
}
