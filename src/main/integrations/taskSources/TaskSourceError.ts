import { UserFacingError } from '../../UserFacingError.ts'

export class TaskSourceError extends UserFacingError {
  /** The state an approved edit is left in: pending edits only need the tracker to be reachable. */
  readonly code: 'pending' | 'conflict' | 'failed'

  constructor(message: string, code: TaskSourceError['code'] = 'failed', options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}
