import { useEffect, useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../../shared/conversations'
import type { WorkItemData } from '../../../../shared/projects'

export function usePlanningContext(initial: Conversation | null): {
  conversation: Conversation | null
  workItem: WorkItemData | null
} {
  const [latest, setLatest] = useState<Conversation | null>(initial)
  const [workItem, setWorkItem] = useState<WorkItemData | null>(null)
  const conversation =
    latest?.id === initial?.id && latest && initial && latest.updatedAt > initial.updatedAt
      ? latest
      : initial
  useEffect(() => {
    let disposed = false
    const refresh = async (): Promise<void> => {
      try {
        const reply = await window.api.projects.request({ action: 'state' })
        if (!disposed && reply.ok)
          setWorkItem(reply.workItems.find(({ id }) => id === initial?.workItemId) ?? null)
      } catch {
        /* The Conversation reports action errors. */
      }
    }
    void refresh()
    if (initial?.id)
      void window.api.conversations
        .request({ action: 'read', conversationId: initial.id })
        .then((reply) => {
          if (disposed || !reply.ok || !reply.conversation) return
          const next = reply.conversation
          setLatest((current) =>
            current?.id === next.id && current.updatedAt > next.updatedAt ? current : next
          )
        })
        .catch(() => {
          /* Retain the last snapshot if the Conversation cannot be refreshed. */
        })
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.id !== initial?.id) return
      setLatest(next)
      if (!isConversationTurnActive(next.turns.at(-1)) || next.status === 'starting') void refresh()
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [initial?.id, initial?.workItemId])
  return { conversation, workItem: workItem?.id === conversation?.workItemId ? workItem : null }
}
