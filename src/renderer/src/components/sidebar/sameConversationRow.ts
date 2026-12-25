import type { ConversationSummary } from '../../../../shared/conversations'
import type { Project } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'

export interface ConversationRowProps {
  conversation: ConversationSummary
  grouped: boolean
  onDelete: (conversation: ConversationSummary) => void
  onOpen: (conversation: ConversationSummary, permanent?: boolean) => void
  onRename: (conversation: ConversationSummary) => void
  project?: Project
  selected: boolean
  seen?: string
  workItem?: WorkItem
}

/** A row changes only when its own presentation or actions change. */
export function sameConversationRow(
  previous: ConversationRowProps,
  next: ConversationRowProps
): boolean {
  return (
    previous.conversation === next.conversation &&
    previous.grouped === next.grouped &&
    previous.onDelete === next.onDelete &&
    previous.onOpen === next.onOpen &&
    previous.onRename === next.onRename &&
    previous.project === next.project &&
    previous.selected === next.selected &&
    previous.seen === next.seen &&
    previous.workItem === next.workItem
  )
}
