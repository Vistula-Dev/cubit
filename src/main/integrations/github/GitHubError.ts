export class GitHubError extends Error {
  constructor(
    message: string,
    readonly kind: 'missing' | 'signed-out' | 'failed' = 'failed'
  ) {
    super(message)
  }
}
