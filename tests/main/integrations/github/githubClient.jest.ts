import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { GitHubStore } from '../../../../src/main/integrations/github/GitHubStore'
import { parseGitHubRemote } from '../../../../src/main/repository/git.ts'
import {
  githubReplySchema,
  githubRequestSchema
} from '../../../../src/shared/integrations/github/contracts'
import { githubAccount as account, createGitHubTestContext } from './githubFixture'

const { directory, fixture } = createGitHubTestContext()

test('GitHub remotes accept HTTPS and SSH and reject credentials and other hosts', () => {
  for (const remote of [
    'https://github.com/octocat/repo.git',
    'git@github.com:octocat/repo.git',
    'ssh://git@github.com/octocat/repo'
  ])
    expect(parseGitHubRemote(remote)).toEqual({ owner: 'octocat', repository: 'repo' })
  for (const remote of [
    'https://github.com.evil.test/o/r',
    'https://token@github.com/o/r',
    'https://github.com/o/../r',
    'file:///tmp/repo'
  ])
    expect(parseGitHubRemote(remote)).toBeNull()
})

test('integration persistence stores links, not credentials, and preserves corrupt data', async () => {
  const store = new GitHubStore(directory())
  await store.update((state) => state)
  const path = join(directory(), 'integrations/github/links.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  expect(document).toMatchObject({ projects: {}, workItems: {} })
  for (const key of ['credential', 'clientId', 'account', 'expiresAt'])
    expect(document).not.toHaveProperty(key)
  await writeFile(path, '{broken')
  await expect(store.update((state) => state)).rejects.toThrow('could not be read')
  expect(await readFile(path, 'utf8')).toBe('{broken')
})

test('account status reuses GitHub CLI authentication without retrieving tokens', async () => {
  const command = jest.fn(async (args: string[]) =>
    args[0] === 'api'
      ? JSON.stringify({ id: account.id, login: account.login, avatar_url: account.avatarUrl })
      : ''
  )
  expect(await new GitHubClient(command).status()).toEqual({ cliStatus: 'connected', account })
  expect(command).toHaveBeenCalledWith(['auth', 'status', '--hostname', 'github.com'])
  expect(command.mock.calls.flat(2)).not.toContain('token')
})

test.each(['missing', 'signed-out'] as const)(
  'CLI %s status provides setup guidance',
  async (kind) => {
    const client = new GitHubClient(async () => {
      throw new GitHubError('setup required', kind)
    })
    expect(await client.status()).toEqual({ cliStatus: kind, account: null })
  }
)

test('transient CLI failures are not reported as signed-out', async () => {
  const client = new GitHubClient(async () => {
    throw new GitHubError('network failed')
  })
  await expect(client.status()).rejects.toThrow('network failed')
})

test('an invalid inactive CLI login does not hide the working active account', async () => {
  const client = new GitHubClient(async (args) => {
    if (args[0] === 'auth') throw new GitHubError('inactive token invalid', 'signed-out')
    return args[0] === 'api'
      ? JSON.stringify({ id: account.id, login: account.login, avatar_url: account.avatarUrl })
      : ''
  })
  expect(await client.status()).toEqual({ cliStatus: 'connected', account })
})

test('API writes use gh api with JSON on stdin, and reject malformed output', async () => {
  const command = jest.fn(async () => '{"number":42}')
  const client = new GitHubClient(command)
  const body = { title: 'Feature', draft: true }
  expect(
    await client.api('/repos/octocat/repo/pulls', z.object({ number: z.number() }), body)
  ).toEqual({ number: 42 })
  expect(command).toHaveBeenCalledWith(
    [
      'api',
      '--hostname',
      'github.com',
      '--method',
      'POST',
      '/repos/octocat/repo/pulls',
      '--input',
      '-'
    ],
    JSON.stringify(body)
  )
  command.mockResolvedValue('private malformed output')
  await expect(client.api('/user', z.object({ id: z.number() }))).rejects.toThrow(
    'unexpected response'
  )
  for (const action of ['signIn', 'signOut', 'pollSignIn'])
    expect(githubRequestSchema.safeParse({ action }).success).toBe(false)
})

test('repository branch discovery reads every CLI page and rejects incomplete or malformed responses', async () => {
  const command = jest.fn(async () =>
    JSON.stringify([[{ name: 'dev' }], [{ name: 'release/next' }, { name: 'dev' }]])
  )
  const client = new GitHubClient(command)
  expect(await client.branches('octocat', 'repo')).toEqual(['dev', 'release/next'])
  expect(command).toHaveBeenCalledWith([
    'api',
    '--hostname',
    'github.com',
    '--method',
    'GET',
    '/repos/octocat/repo/branches?per_page=100',
    '--paginate',
    '--slurp'
  ])
  command.mockResolvedValue(JSON.stringify([{ name: 'partial page without pagination' }]))
  await expect(client.branches('octocat', 'repo')).rejects.toThrow('unexpected response')
  command.mockResolvedValue('private malformed output')
  await expect(client.branches('octocat', 'repo')).rejects.not.toThrow('private malformed output')
  command.mockRejectedValue(new GitHubError('Branch listing failed. Retry.'))
  await expect(client.branches('octocat', 'repo')).rejects.toThrow('Branch listing failed')
})

test('the account and repository are read again only when asked, after 30 seconds, or after a failure', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
  const paths: string[] = []
  let offline = false
  const client = new GitHubClient(async (args) => {
    paths.push(args[5])
    if (offline) throw new GitHubError('network failed', 'offline')
    return JSON.stringify(
      args[5] === '/user'
        ? { id: account.id, login: account.login, avatar_url: account.avatarUrl }
        : { id: 5, name: 'repo', owner: { login: 'octocat' }, default_branch: 'main' }
    )
  })
  const read = async (): Promise<void> => {
    expect(await client.recentAccount()).toEqual(account)
    expect(await client.repository('/repositories/5')).toMatchObject({ id: 5 })
  }
  await read()
  await read()
  expect(paths).toEqual(['/user', '/repositories/5'])
  await client.account()
  expect(paths).toHaveLength(3)
  now.mockReturnValue(1_030_000)
  await read()
  expect(paths).toHaveLength(5)
  client.forget()
  offline = true
  await expect(client.recentAccount()).rejects.toThrow('network failed')
  offline = false
  await read()
  expect(paths).toHaveLength(8)
})

test('polling a pull request reuses the account and repository, but publishing checks them again', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr(f.remotePr())
  const api = jest.spyOn(f.client, 'api')
  const paths = (): string[] => api.mock.calls.map(([path]) => path)
  await f.service.request({ action: 'syncWorkItem', ...context })
  api.mockClear()
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true
  })
  expect(paths()).toEqual(['/repos/octocat/repo/pulls/42', 'graphql'])

  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  f.switchAccount(2)
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('another GitHub account') })
  expect(f.push).not.toHaveBeenCalled()
})

test('repository setup discovers its actual default branch without saving a binding', async () => {
  const f = await fixture('dev')
  await f.service.request({ action: 'unbind', projectId: f.projectId })
  const request = { action: 'repository', projectId: f.projectId, remote: 'origin' }
  expect(githubReplySchema(request).parse(await f.service.request(request))).toEqual({
    ok: true,
    defaultBranch: 'dev',
    branches: ['dev', 'release/next'],
    mergeOptions: { methods: ['squash', 'merge', 'rebase'], autoMergeAllowed: false }
  })
  expect((await f.store.read()).projects[f.projectId]).toBeUndefined()
  expect(await f.service.request({ ...request, remote: 'unrecognized' })).toMatchObject({
    ok: false,
    error: expect.stringContaining('detected GitHub repository')
  })
  expect(await f.service.request({ ...request, projectId: randomUUID() })).toMatchObject({
    ok: false
  })
  expect(githubRequestSchema.safeParse({ ...request, owner: 'arbitrary-owner' }).success).toBe(
    false
  )
  f.failRead()
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: 'GitHub request failed'
  })
})

test('repository discovery requires a signed-in account and rejects an account change during loading', async () => {
  const f = await fixture('dev')
  const request = { action: 'repository', projectId: f.projectId, remote: 'origin' }
  const readAccount = jest.spyOn(f.client, 'account')
  readAccount.mockRejectedValueOnce(new GitHubError('Sign in to GitHub and retry.', 'signed-out'))
  expect(await f.service.request(request)).toEqual({
    ok: false,
    error: 'Sign in to GitHub and retry.'
  })
  readAccount.mockResolvedValueOnce(account).mockResolvedValueOnce({ ...account, id: 2 })
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('account changed while loading branches')
  })
})

test('a log is read with its colors, also by an older GitHub CLI that does not know the option', async () => {
  const log = '\u001b[31mfailed\u001b[39m'
  const path = '/repos/octocat/repo/actions/jobs/7/logs'
  const execute = jest.fn(async (args: string[]): Promise<string> => {
    if (args.includes('--allow-escape-sequences'))
      throw new GitHubError('GitHub CLI request failed: unknown flag: --allow-escape-sequences')
    return log
  })
  expect(await new GitHubClient(execute).text(path)).toBe(log)

  execute.mockClear()
  execute.mockImplementation(async (args) => {
    if (!args.includes('--allow-escape-sequences'))
      throw new GitHubError(
        'GitHub CLI request failed: the response contains terminal escape sequences'
      )
    return log
  })
  expect(await new GitHubClient(execute).text(path)).toBe(log)
  expect(execute).toHaveBeenCalledTimes(1)
})
