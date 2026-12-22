import { useState } from 'react'
import type { ConversationModelTarget } from '../../../../shared/conversations'

export interface PlanningStartControls {
  busy: boolean
  error: string | null
  start: (estimate: ConversationModelTarget, planning: ConversationModelTarget) => Promise<void>
}

export function usePlanningStart(
  workItemId: string,
  onStarted: (id: string) => void
): PlanningStartControls {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async (
    estimateTarget: ConversationModelTarget,
    planningTarget: ConversationModelTarget
  ): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action: 'startPlanning',
        workItemId,
        estimateTarget,
        planningTarget
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!reply.conversation) throw new Error('Planning Conversation could not be opened.')
      onStarted(reply.conversation.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Planning could not start.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, start }
}
