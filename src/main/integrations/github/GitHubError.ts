import { UserFacingError } from '../../UserFacingError.ts'

export class GitHubError extends UserFacingError {
  readonly kind: 'missing' | 'signed-out' | 'offline' | 'failed'
  /** Whether the user may confirm the action without the missing Review. */
  readonly reviewRequired: boolean

  constructor(
    message: string,
    kind: GitHubError['kind'] = 'failed',
    { reviewRequired = false, ...options }: ErrorOptions & { reviewRequired?: boolean } = {}
  ) {
    super(message, options)
    this.kind = kind
    this.reviewRequired = reviewRequired
  }
}
