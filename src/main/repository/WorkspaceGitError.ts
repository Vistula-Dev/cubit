import { UserFacingError } from '../UserFacingError.ts'
export class WorkspaceGitError extends UserFacingError {
  constructor(operation: string, cause: unknown) {
    const error = typeof cause === 'object' && cause !== null ? cause : {}
    const code = 'code' in error ? error.code : undefined
    const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr : ''
    const detail =
      code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? 'Git returned too much data. Review the untracked and generated files in the workspace, then retry.'
        : /filename too long|file name too long/i.test(stderr)
          ? 'Git could not access a path because it is too long. Review the workspace paths or Git long path support, then retry.'
          : 'Git reported an error. Check the workspace repository and retry.'
    super(`Could not ${operation}. ${detail}`, { cause })
    this.name = 'WorkspaceGitError'
  }
}
