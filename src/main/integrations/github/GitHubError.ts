import { UserFacingError } from '../../UserFacingError.ts'

export class GitHubError extends UserFacingError {
  readonly kind: 'missing' | 'signed-out' | 'offline' | 'failed'
  /** Whether the user may confirm the action without the missing Review. */
  readonly reviewRequired: boolean
  /** What GitHub CLI printed before it failed. */
  readonly output?: string

  constructor(
    message: string,
    kind: GitHubError['kind'] = 'failed',
    {
      reviewRequired = false,
      output,
      ...options
    }: ErrorOptions & { reviewRequired?: boolean; output?: string } = {}
  ) {
    super(message, options)
    this.kind = kind
    this.reviewRequired = reviewRequired
    this.output = output
  }
}
