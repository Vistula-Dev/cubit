import { randomUUID } from 'node:crypto'
import type { GitHubApproval } from '../src/shared/integrations/github/contracts'

const executeFile = jest.fn()
jest.mock('node:child_process', () => ({ execFile: executeFile }))

import { GitHubWorkspace } from '../src/main/integrations/github/GitHubWorkspace'

const approval: GitHubApproval = {
  headCommit: 'a'.repeat(40),
  branch: 'cubit/feature',
  binding: {
    accountId: 1,
    repositoryId: 5,
    owner: 'octocat',
    repository: 'repo',
    remote: 'origin',
    baseBranch: 'main'
  }
}

beforeEach(() => executeFile.mockReset())

test('authenticated push pins the approved SHA, bypasses hooks, and keeps the token out of argv', async () => {
  executeFile.mockImplementation((_file, args, _options, callback) => {
    if (args[0] === 'config')
      callback(Object.assign(new Error('no URL rewrites'), { code: 1 }), '', '')
    else callback(null, { stdout: '', stderr: '' })
  })
  const token = `private-${randomUUID()}`
  await new GitHubWorkspace().push('/workspace', approval, token)
  const [, args, options] = executeFile.mock.calls[1]
  expect(args).toEqual([
    'push',
    '--porcelain',
    '--',
    'https://github.com/octocat/repo.git',
    `${approval.headCommit}:refs/heads/cubit/feature`
  ])
  expect(JSON.stringify(args)).not.toContain(token)
  expect(JSON.stringify(args)).not.toContain('--force')
  const entries = Object.keys(options.env)
    .filter((key) => key.startsWith('GIT_CONFIG_KEY_'))
    .map((key) => [options.env[key], options.env[key.replace('KEY', 'VALUE')]])
  expect(entries).toContainEqual([
    'http.https://github.com/.extraHeader',
    `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
  ])
  expect(entries).toContainEqual(['credential.helper', ''])
  expect(entries).toContainEqual(['http.followRedirects', 'false'])
  expect(entries).toContainEqual([
    'core.hooksPath',
    process.platform === 'win32' ? 'NUL' : '/dev/null'
  ])
})

test('URL rewriting prevents an authenticated push', async () => {
  executeFile.mockImplementation((_file, _args, _options, callback) =>
    callback(null, { stdout: 'url.evil.insteadof https://github.com/', stderr: '' })
  )
  await expect(new GitHubWorkspace().push('/workspace', approval, 'secret')).rejects.toThrow(
    'URL rewrites'
  )
  expect(executeFile).toHaveBeenCalledTimes(1)
})

test('Git process errors do not reveal credentials or subprocess output', async () => {
  executeFile.mockImplementation((_file, args, _options, callback) => {
    if (args[0] === 'config') callback(Object.assign(new Error('none'), { code: 1 }), '', '')
    else callback(new Error('private-token in stdout and stderr'), '', '')
  })
  await expect(new GitHubWorkspace().push('/workspace', approval, 'private-token')).rejects.toThrow(
    'Push did not complete'
  )
  await expect(
    new GitHubWorkspace().push('/workspace', approval, 'private-token')
  ).rejects.not.toThrow('private-token')
})
