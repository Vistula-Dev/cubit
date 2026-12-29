import { useEffect, useMemo } from 'react'
import { z } from 'zod'
import type { ConversationSummary } from '../../../../shared/conversations'
import { useSavedState } from '../../utils/useSavedState'
import { latestMessage } from './sidebarState'

export const seenMessagesKey = 'sidebar-seen-messages'
const savedMessagesSchema = z.record(z.string(), z.string())
const emptySeen: Record<string, string> = {}

/** Shares the last read message of each Conversation across windows; the open one is always read. */
export function useSeenMessages(
  conversations: ConversationSummary[],
  currentId: string | null
): Record<string, string> {
  const [seen, setSeen] = useSavedState(seenMessagesKey, savedMessagesSchema, emptySeen, {
    sync: true
  })
  const current = currentId ? conversations.find(({ id }) => id === currentId) : undefined
  const currentMessage = current ? latestMessage(current) : null
  useEffect(() => {
    if (!currentId || !currentMessage) return
    if (seen[currentId] === currentMessage) return
    setSeen((value) =>
      value[currentId] === currentMessage ? value : { ...value, [currentId]: currentMessage }
    )
  }, [currentId, currentMessage, seen, setSeen])
  return useMemo(() => {
    if (!currentId || !currentMessage || seen[currentId] === currentMessage) return seen
    return { ...seen, [currentId]: currentMessage }
  }, [currentId, currentMessage, seen])
}
