import { createContext } from 'react'

export const ArchiveConversationContext = createContext<((id: string) => void) | null>(null)
