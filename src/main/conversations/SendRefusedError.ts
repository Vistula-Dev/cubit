import type { SendRefusal } from '../../shared/conversations.ts'
import { UserFacingError } from '../UserFacingError.ts'

function describe(refusal: SendRefusal): string {
  switch (refusal.kind) {
    case 'confirmBranch':
      if (!refusal.moved)
        return `Switching to ${refusal.branch} needs your confirmation. Send the message again.`
      return refusal.currentBranch
        ? `The checkout is now on ${refusal.currentBranch}.`
        : 'The checkout is no longer on a branch.'
    case 'checkoutBusy':
      return `${refusal.conversation.title} is working here.`
    case 'localChanges':
      return `Git did not switch to ${refusal.branch} because it would overwrite local changes.`
  }
}

/** A message that was refused before anything changed, with what the user can do about it. */
export class SendRefusedError extends UserFacingError {
  readonly refusal: SendRefusal

  constructor(refusal: SendRefusal, cause?: unknown) {
    super(describe(refusal), { cause })
    this.refusal = refusal
  }
}
