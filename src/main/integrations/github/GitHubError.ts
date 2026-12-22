import { UserFacingError } from '../../UserFacingError.ts'
export class GitHubError extends UserFacingError {
  constructor(
    message: string,
    readonly kind: 'missing' | 'signed-out' | 'offline' | 'failed' = 'failed',
    readonly reviewRequired = false
  ) {
    super(message)
  }
}
