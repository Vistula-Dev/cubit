import { createContext, useContext } from 'react'
import type { Conversation } from '../../../../shared/conversations'

type OpenConversation = (conversation: Conversation) => void

export const ConversationNavigationContext = createContext<OpenConversation | null>(null)

export function useOpenConversation(): OpenConversation {
  const open = useContext(ConversationNavigationContext)
  if (!open) throw new Error('Conversation navigation is unavailable.')
  return open
}
