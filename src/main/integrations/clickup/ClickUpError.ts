import { UserFacingError } from '../../UserFacingError.ts'
export class ClickUpError extends UserFacingError {
  constructor(
    message: string,
    readonly code: 'pending' | 'conflict' | 'failed' = 'failed'
  ) {
    super(message)
  }
}
