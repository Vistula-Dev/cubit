import { useConversationDetails } from './useConversationDetails'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'
import { useWorkbenchRecords } from '../workbench/workbenchRecordsContext'

/** The current state of a Conversation that was read earlier, with its Work Item. */
export function useLiveConversation<Snapshot extends Conversation | null>(
  snapshot: Snapshot
): { conversation: Snapshot | Conversation; workItem: WorkItem | null } {
  const { workItems } = useWorkbenchRecords()
  const [live] = useConversationDetails(snapshot ? [snapshot.id] : [])
  const conversation = live ?? snapshot
  const workItem = workItems.find(({ id }) => id === conversation?.workItemId) ?? null
  return { conversation, workItem }
}
