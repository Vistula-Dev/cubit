import { useConversationDetails } from './useConversationDetails'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'
import { workItemStore } from '../workbench/entityStores'
import { useEntity } from '../workbench/useEntityStore'
import { useTabActive } from '../workbench/tabContext'

/** The current state of a Conversation that was read earlier, with its Work Item. */
export function useLiveConversation<Snapshot extends Conversation | null>(
  snapshot: Snapshot
): { conversation: Snapshot | Conversation; workItem: WorkItem | null } {
  const [live] = useConversationDetails(snapshot ? [snapshot.id] : [])
  const conversation = live ?? snapshot
  const active = useTabActive()
  const workItem = useEntity(workItemStore, conversation?.workItemId ?? '', active) ?? null
  return { conversation, workItem }
}
