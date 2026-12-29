import { UserFacingError } from '../../UserFacingError.ts'

export interface TaskFailure {
  reason:
    | 'limit'
    | 'offline'
    | 'service'
    | 'signedOut'
    | 'denied'
    | 'missing'
    | 'moved'
    | 'refused'
    | 'unreadable'
    | 'other'
  sent: 'no' | 'refused' | 'unknown'
  retryAt?: number | null
}

export function isTemporary(error: unknown): boolean {
  return error instanceof TaskSourceError && ['limit', 'offline', 'service'].includes(error.reason)
}

export function httpFailure(status: number): TaskFailure {
  if (status >= 500) return { reason: 'service', sent: 'unknown' }
  if (status < 400) return { reason: 'other', sent: 'unknown' }
  const reasons: Partial<Record<number, TaskFailure['reason']>> = {
    401: 'signedOut',
    403: 'denied',
    404: 'missing',
    410: 'missing',
    429: 'limit'
  }
  return { reason: reasons[status] ?? 'refused', sent: 'refused' }
}

export class TaskSourceError extends UserFacingError implements TaskFailure {
  readonly code: 'pending' | 'conflict' | 'failed'
  readonly reason: TaskFailure['reason']
  readonly sent: TaskFailure['sent']
  readonly retryAt: number | null

  constructor(
    message: string,
    failure: TaskFailure | 'conflict' = { reason: 'other', sent: 'no' },
    options?: ErrorOptions
  ) {
    super(message, options)
    const details = failure === 'conflict' ? ({ reason: 'other', sent: 'no' } as const) : failure
    this.reason = details.reason
    this.sent = details.sent
    this.retryAt = failure === 'conflict' ? null : (failure.retryAt ?? null)
    // Server failures are temporary, but an edit may already have been applied.
    this.code =
      failure === 'conflict'
        ? 'conflict'
        : this.reason === 'offline' || this.reason === 'limit'
          ? 'pending'
          : 'failed'
  }
}
