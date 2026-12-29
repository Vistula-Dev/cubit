import { UserFacingError } from '../../UserFacingError.ts'

export class TaskSourceError extends UserFacingError {
  /** The state an approved edit is left in: pending edits only need the tracker to be reachable. */
  readonly code: 'pending' | 'conflict' | 'failed'
  /** When the request budget allows retrying, in epoch milliseconds. */
  readonly retryAt?: number
  /** Whether the remote write had already been sent when the answer was lost. */
  readonly uncertain: boolean

  constructor(
    message: string,
    code: TaskSourceError['code'] = 'failed',
    {
      retryAt,
      uncertain = false,
      ...options
    }: ErrorOptions & { retryAt?: number; uncertain?: boolean } = {}
  ) {
    super(message, options)
    this.code = code
    this.retryAt = retryAt
    this.uncertain = uncertain
  }
}
