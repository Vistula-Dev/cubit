import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import {
  getReviewChecks,
  type ReviewChangeRequestReason
} from '../../../../../shared/workItems/review'
import { ChangeRequestDialog } from './ChangeRequestDialog'
import { changeRequestOwner } from './useChangeRequestDraft'

/** The change request of a Review, with the reasons that Cubit and GitHub give for it. */
export function ReviewChangeDialog({
  conversation,
  workItem,
  reasons,
  onClose
}: {
  conversation: Conversation
  workItem: WorkItemData
  reasons: readonly ReviewChangeRequestReason[]
  onClose: () => void
}): React.JSX.Element {
  const failedCheckNames = getReviewChecks(workItem.timeline)
    .filter((check) => check.status === 'failed')
    .map((check) => check.check.name)
  return (
    <ChangeRequestDialog
      owner={changeRequestOwner(conversation.id, workItem)}
      reviewTarget={conversation.reviewRun?.profile.target ?? conversation.target}
      reasons={reasons}
      failedCheckNames={failedCheckNames}
      onClose={onClose}
    />
  )
}
