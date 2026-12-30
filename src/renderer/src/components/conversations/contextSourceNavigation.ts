import { createContext, useContext } from 'react'
import type { ContextChip } from '../../../../shared/contextChips'

export type OpenContextSource = (chip: ContextChip) => void

export const ContextSourceNavigationContext = createContext<OpenContextSource | null>(null)

export function useOpenContextSource(): OpenContextSource | null {
  return useContext(ContextSourceNavigationContext)
}

export function hasContextSourceLink(chip: ContextChip): boolean {
  const { source } = chip
  return Boolean(
    source.url ||
    chip.kind === 'terminal' ||
    source.conversationId ||
    source.workItemId ||
    source.projectId
  )
}
