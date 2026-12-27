import {
  githubBindingSchema,
  githubPullRequestRequestSchema,
  type GitHubApproval
} from '../../../../src/shared/integrations/github/contracts'

const executeFile = jest.fn()
jest.mock('node:child_process', () => ({ execFile: executeFile }))

import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { executeGitHub } from '../../../../src/main/integrations/github/GitHubClient'

const approval: GitHubApproval = {
  headCommit: 'a'.repeat(40),
  branch: 'cubit/feature',
  binding: {
    accountId: 1,
    repositoryId: 5,
    owner: 'octocat',
    repository: 'repo',
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: false,
    pushTimeoutMinutes: 2
  }
}
const child = { stdin: { on: jest.fn(), end: jest.fn() } }
beforeEach(() => {
  executeFile.mockReset()
  child.stdin.end.mockReset()
})

test('normal Git push pins the approved SHA and preserves remote credentials and hooks', async () => {
  executeFile.mockImplementation((_file, _args, _options, callback) =>
    callback(null, { stdout: '', stderr: '' })
  )
  await new GitHubWorkspace().push('/workspace', approval)
  const [, args, options] = executeFile.mock.calls[0]
  expect(args).toEqual([
    'push',
    '--porcelain',
    '--',
    'origin',
    `${approval.headCommit}:refs/heads/cubit/feature`
  ])
  expect(args).not.toContain('--force')
  expect(options.env.GIT_CONFIG_COUNT).toBe(process.env.GIT_CONFIG_COUNT)
  expect(options.env.GIT_TERMINAL_PROMPT).toBe('0')
  expect(JSON.stringify(args)).not.toContain('core.hooksPath')
  expect(executeFile).toHaveBeenCalledTimes(1)
})

test('push errors preserve publication recovery guidance and do not reveal subprocess output', async () => {
  executeFile.mockImplementation((_file, _args, _options, callback) =>
    callback(new Error('private-token in stderr'), '', '')
  )
  await expect(new GitHubWorkspace().push('/workspace', approval)).rejects.toThrow(
    'gh auth setup-git'
  )
  await expect(new GitHubWorkspace().push('/workspace', approval)).rejects.not.toThrow(
    'private-token'
  )
})

test.each([
  ['ENOENT', '', 'missing'],
  [4, 'private-token', 'signed-out'],
  [1, 'not logged into any GitHub hosts', 'signed-out']
])('gh process failure %s is classified without leaking stderr', async (code, stderr, kind) => {
  executeFile.mockImplementation((_file, _args, _options, callback) => {
    callback(Object.assign(new Error('private-token'), { code }), '', stderr)
    return child
  })
  await expect(executeGitHub(['auth', 'status'])).rejects.toMatchObject({ kind })
  await expect(executeGitHub(['auth', 'status'])).rejects.not.toThrow('private-token')
})

test('gh request failures show useful output while redacting credentials', async () => {
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890'
  executeFile.mockImplementation((_file, _args, _options, callback) => {
    callback(Object.assign(new Error('failed'), { code: 1 }), `token=${token}`, 'HTTP 422')
    return child
  })
  await expect(executeGitHub(['api', '/repos/o/r/pulls'])).rejects.toThrow('HTTP 422')
  await expect(executeGitHub(['api', '/repos/o/r/pulls'])).rejects.not.toThrow(token)
  await expect(executeGitHub(['api', '/repos/o/r/pulls'])).rejects.toMatchObject({ kind: 'failed' })
})

test('gh process receives JSON on stdin instead of command arguments', async () => {
  executeFile.mockImplementation((_file, _args, _options, callback) => {
    callback(null, '{"number":42}', '')
    return child
  })
  const payload = '{"title":"Feature"}'
  expect(await executeGitHub(['api', '/repos/o/r/pulls', '--input', '-'], payload)).toBe(
    '{"number":42}'
  )
  expect(child.stdin.end).toHaveBeenCalledWith(payload)
  expect(executeFile.mock.calls[0][1]).not.toContain(payload)
})

test.each(['initial', 'subsequent'])(
  '%s push reports its configured deadline safely',
  async (path) => {
    jest.useFakeTimers()
    try {
      executeFile.mockImplementation((_file, _args, options, callback) => {
        options.signal.addEventListener('abort', () => callback(new Error('private-token'), '', ''))
      })
      const workspace = new GitHubWorkspace()
      const operation =
        path === 'initial'
          ? workspace.createBranch('/workspace', 'origin', 'feature', 'a'.repeat(40), 5)
          : workspace.push('/workspace', {
              ...approval,
              binding: { ...approval.binding, pushTimeoutMinutes: 5 }
            })
      const result = operation.catch((error: Error) => error.message)
      await jest.advanceTimersByTimeAsync(299_999)
      expect(executeFile.mock.calls[0][2].signal.aborted).toBe(false)
      await jest.advanceTimersByTimeAsync(1)
      const message = await result
      expect(message).toContain('5 minutes')
      expect(message).toContain('increase the limit')
      expect(message).toContain('remote may already have received the commit')
      expect(message).toContain('refresh before retrying')
      expect(message).not.toContain('private-token')
    } finally {
      jest.useRealTimers()
    }
  }
)

test('binding and bind requests default and validate push timeout', () => {
  const { pushTimeoutMinutes, ...oldBinding } = approval.binding
  expect(pushTimeoutMinutes).toBe(2)
  expect(githubBindingSchema.parse(oldBinding).pushTimeoutMinutes).toBe(2)
  const request = {
    action: 'bind',
    projectId: '00000000-0000-4000-8000-000000000001',
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: false
  }
  expect(githubPullRequestRequestSchema.parse(request)).toMatchObject({ pushTimeoutMinutes: 2 })
  for (const value of [0, 16, 1.5]) {
    expect(
      githubBindingSchema.safeParse({ ...oldBinding, pushTimeoutMinutes: value }).success
    ).toBe(false)
    expect(
      githubPullRequestRequestSchema.safeParse({ ...request, pushTimeoutMinutes: value }).success
    ).toBe(false)
  }
  for (const value of [1, 15])
    expect(
      githubBindingSchema.parse({ ...oldBinding, pushTimeoutMinutes: value }).pushTimeoutMinutes
    ).toBe(value)
})
