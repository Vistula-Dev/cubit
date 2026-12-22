import type { ConversationModelTarget } from '../../../../../shared/conversations'
import { useConversationAction } from '../useConversationAction'

export interface PlanningStartControls {
  busy: boolean
  error: string | null
  start: (estimate: ConversationModelTarget, planning: ConversationModelTarget) => Promise<void>
}

export function usePlanningStart(
  workItemId: string,
  onStarted: (id: string) => void
): PlanningStartControls {
  const { busy, error, run } = useConversationAction()
  const start: PlanningStartControls['start'] = async (estimateTarget, planningTarget) => {
    const reply = await run({ action: 'startPlanning', workItemId, estimateTarget, planningTarget })
    if (reply) onStarted(reply.conversation.id)
  }
  return { busy, error, start }
}
