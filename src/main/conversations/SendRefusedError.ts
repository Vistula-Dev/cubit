import { describeSendRefusal, type SendRefusal } from '../../shared/conversations.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** A message that was refused before anything changed, with what the user can do about it. */
export class SendRefusedError extends UserFacingError {
  readonly refusal: SendRefusal

  constructor(refusal: SendRefusal, cause?: unknown) {
    super(describeSendRefusal(refusal), { cause })
    this.refusal = refusal
  }
}
