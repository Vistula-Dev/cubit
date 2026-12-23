import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WorkspaceGitError } from '../../../src/main/repository/WorkspaceGitError.ts'

test('workspace Git errors provide actionable guidance without exposing command output', () => {
  const overflow = new WorkspaceGitError('collect workspace changes', {
    code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
    stderr: 'private path'
  })
  assert.match(overflow.message, /too much data/)
  assert.doesNotMatch(overflow.message, /private path/)
  const longPath = new WorkspaceGitError('prepare the Work Item Workspace', {
    stderr: 'error: private path: Filename too long'
  })
  assert.match(longPath.message, /path because it is too long/)
  assert.doesNotMatch(longPath.message, /private path/)
  assert.match(
    new WorkspaceGitError('prepare workspace', new Error('secret')).message,
    /Git reported an error/
  )
})
