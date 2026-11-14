export class ClickUpError extends Error {
  constructor(
    message: string,
    readonly code: 'pending' | 'conflict' | 'failed' = 'failed'
  ) {
    super(message)
  }
}
