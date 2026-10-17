import type { Conversation } from '../../../shared/conversations.ts'
import type { WorkItem } from '../models/WorkItem.ts'
import { getKanbanColumn } from '../models/kanban.ts'
import { needsAttention } from './sidebarState.ts'

export interface BoardAttentionItem {
  workItem: WorkItem
  reason: string
}

export function getBoardAttentionItems(
  workItems: WorkItem[],
  conversations: Conversation[]
): BoardAttentionItem[] {
  return workItems.flatMap((workItem) => {
    const stage = workItem.lifecycleState
    const reason = conversations.some(
      (conversation) => conversation.workItemId === workItem.id && needsAttention(conversation)
    )
      ? 'Conversation needs attention'
      : getKanbanColumn(stage).id === 'attention'
        ? stage.replaceAll('_', ' ')
        : workItem.timeline.findLast(
              ({ type }) =>
                type === 'planning_failed' ||
                type === 'planning_requested' ||
                type === 'implementation_plan_accepted'
            )?.type === 'planning_failed'
          ? 'Planning failed'
          : stage === 'implementation_complete' || stage === 'review'
            ? 'Ready for review'
            : null
    return reason ? [{ workItem, reason }] : []
  })
}
