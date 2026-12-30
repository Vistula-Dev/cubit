import { httpFailure, type TaskFailure } from '../taskSources/TaskSourceError.ts'
import { UserFacingError } from '../../UserFacingError.ts'

export class GitHubError extends UserFacingError {
  readonly failure: TaskFailure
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
      failure,
      ...options
    }: ErrorOptions & { reviewRequired?: boolean; output?: string; failure?: TaskFailure } = {}
  ) {
    super(message, options)
    this.kind = kind
    this.failure =
      failure ??
      (kind === 'signed-out'
        ? { reason: 'signedOut', sent: 'no' }
        : kind === 'offline'
          ? { reason: 'offline', sent: 'unknown' }
          : { reason: 'other', sent: kind === 'missing' ? 'no' : 'unknown' })
    this.reviewRequired = reviewRequired
    this.output = output
  }
}

export function githubCommandFailure(stderr: string, killed: boolean): TaskFailure {
  const status = /HTTP (\d{3})\b/i.exec(stderr)?.[1]
  if (status) {
    const failure = httpFailure(Number(status))
    if (
      failure.reason === 'limit' ||
      (status === '403' && /rate limit|abuse detection/i.test(stderr))
    )
      return { reason: 'limit', sent: 'refused', retryAt: Date.now() + 60_000 }
    return failure
  }
  if (killed || /timeout|timed out|deadline exceeded|connection reset|unexpected EOF/i.test(stderr))
    return { reason: 'offline', sent: 'unknown' }
  if (
    /no such host|connection refused|actively refused|network is unreachable|ENOTFOUND|ECONNREFUSED/i.test(
      stderr
    )
  )
    return { reason: 'offline', sent: 'no' }
  if (/error connecting to|dial tcp/i.test(stderr)) return { reason: 'offline', sent: 'unknown' }
  return { reason: 'other', sent: 'unknown' }
}
