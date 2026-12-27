import { readWorkItems } from '../../../support/readWorkItems.ts'
import type { PullRequestSummaries } from '../../../../src/main/integrations/github/pullRequestDescription'
import { conversationRecordSchema } from '../../../../src/shared/conversations'
import { runSchema } from '../../../../src/shared/workItems/runs'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient'
import { GitHubConnection } from '../../../../src/main/integrations/github/GitHubConnection'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { GitHubMerging } from '../../../../src/main/integrations/github/GitHubMerging'
import {
  GitHubPullRequests,
  type PullRequestOptions
} from '../../../../src/main/integrations/github/GitHubPullRequests'
import { GitHubService } from '../../../../src/main/integrations/github/GitHubService'
import { GitHubStore } from '../../../../src/main/integrations/github/GitHubStore'
import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { PullRequestLinks } from '../../../../src/main/integrations/github/PullRequestLinks'
import { parseGitHubRemote } from '../../../../src/main/repository/git.ts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService'
import { ProjectService } from '../../../../src/main/projects/ProjectService'
import type { Preferences } from '../../../../src/shared/settings'
import { getWorkItemLifecycle } from '../../../../src/shared/workItems/workItemLifecycle'
import { createWorkItemTimelineEntry } from '../../../../src/shared/workItems/workItemTimeline'
import {
  githubReplySchema,
  githubRequestSchema
} from '../../../../src/shared/integrations/github/contracts'

const summarize = jest.fn(async (): Promise<PullRequestSummaries> => ({
  implementation: 'Implemented the requested feature.',
  review: 'Reviewed compliance and fulfillment.'
}))
const options = {
  workspace: new GitHubWorkspace(),
  runActive: () => false,
  pullRequestTarget: () => 'project-default' as const,
  removeCredits: () => true,
  summarize
}
const execute = promisify(execFile)
const account = { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
let directory: string
beforeEach(async () => {
  summarize.mockClear()
  directory = await mkdtemp(join(tmpdir(), 'cubit-github-'))
})
afterEach(async () => {
  jest.restoreAllMocks()
  expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
  expect(directory).toContain('cubit-github-')
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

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
  const store = new GitHubStore(directory)
  await store.update((state) => state)
  const path = join(directory, 'integrations/github/links.json')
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

interface GitHubFixture {
  service: GitHubService
  client: GitHubClient
  store: GitHubStore
  persistence: PersistenceService
  projects: ProjectService
  projectId: string
  workItemId: string
  cwd: string
  head: string
  git: (cwd: string, ...args: string[]) => Promise<string>
  push: jest.SpyInstance
  setPr: (value: Record<string, unknown>) => void
  remotePr: () => Record<string, unknown>
  failRead: () => void
  timeoutCreation: () => void
  postCount: () => number
  switchAccount: (id: number) => void
  setRepository: (flags: Record<string, unknown>) => void
  /** Makes GitHub refuse auto-merge, as it does for a pull request that can already merge. */
  refuseAutoMerge: () => void
  writes: { path: string; method: string; body: Record<string, unknown> }[]
}

function createService(
  parts: Pick<GitHubFixture, 'store' | 'client' | 'projects' | 'persistence'>,
  pullRequestOptions: PullRequestOptions,
  changed?: () => void
): GitHubService {
  const { store, client, projects, persistence } = parts
  const connection = new GitHubConnection(store, client, projects)
  const links = new PullRequestLinks(store, client, connection, persistence)
  const merging = new GitHubMerging(client, connection, links, pullRequestOptions.removeCredits)
  return new GitHubService(
    client,
    connection,
    new GitHubPullRequests(store, client, connection, links, merging, projects, pullRequestOptions),
    merging,
    changed
  )
}

async function fixture(defaultBranch = 'main'): Promise<GitHubFixture> {
  const repository = join(directory, 'repository')
  await execute('git', ['init', '-b', 'main', repository])
  const git = async (cwd: string, ...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()
  await writeFile(join(repository, 'example.txt'), 'base')
  await git(repository, 'add', '.')
  await git(
    repository,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'base'
  )
  await git(repository, 'remote', 'add', 'origin', 'git@github.com:octocat/repo.git')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository
  })
  if (!created.ok || !created.project) throw new Error('Fixture project failed')
  const projectId = created.project.id
  const result = await projects.request({
    action: 'createWorkItem',
    projectId,
    name: 'Feature',
    description: 'Do the work',
    assistanceMode: true
  })
  if (!result.ok) throw new Error('Fixture work item failed')
  const workItemId = (await readWorkItems(projects))[0].id
  const cwd = await projects.workspaces.prepare(workItemId)
  await writeFile(join(cwd, 'example.txt'), 'implemented')
  await git(cwd, 'add', '.')
  await git(
    cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'implementation'
  )
  const head = await git(cwd, 'rev-parse', 'HEAD')
  const reviewId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const reviewRun = runSchema.parse({
    id: reviewId,
    profile: {
      target: { providerId: 'codex', modelId: 'test', effort: null },
      accessScope: 'workspace-write',
      interactionMode: 'autonomous'
    },
    status: 'completed',
    startedAt: now,
    finishedAt: now,
    turnId,
    stageResult: { content: 'Reviewed', changedFiles: ['example.txt'], acceptedAt: now }
  })
  const reviewConversation = conversationRecordSchema.parse({
    id: randomUUID(),
    projectId,
    workItemId,
    purpose: 'review',
    title: 'Review',
    titleIsCustom: true,
    turns: [
      {
        id: turnId,
        runId: reviewId,
        status: 'completed',
        error: null,
        messages: [],
        createdAt: now,
        updatedAt: now
      }
    ],
    selectedTurnId: turnId,
    status: 'completed',
    error: null,
    createdAt: now,
    updatedAt: now,
    provider: { threadId: null, turnId: null }
  })
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      conversations: [reviewConversation],
      workItems: state.workItems.map((item) => ({
        ...item,
        reviewRuns: [reviewRun],
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({
            type: 'implementation_accepted',
            description: 'Accepted',
            payload: { commit: head, message: 'implementation', output: 'Feature implemented' }
          }),
          createWorkItemTimelineEntry(
            {
              type: 'review_prepared',
              agentRunId: reviewId,
              description: 'Reviewed',
              payload: { commit: head, output: 'Reviewed' }
            },
            now
          )
        ]
      }))
    }
  }))
  const store = new GitHubStore(join(directory, 'app'))
  let currentAccount = account
  let pr: Record<string, unknown> | null = null
  let postCount = 0
  let failRead = false
  let timeoutCreation = false
  let repositoryFlags: Record<string, unknown> = {}
  let refuseAutoMerge = false
  const writes: GitHubFixture['writes'] = []
  const remotePr = (): Record<string, unknown> => ({
    number: 42,
    node_id: 'PR_node42',
    title: 'Feature',
    body: 'Description',
    html_url: 'https://github.com/octocat/repo/pull/42',
    state: 'open',
    draft: true,
    merged_at: null,
    head: { ref: 'cubit/feature', sha: head, repo: { id: 5 } },
    base: { ref: 'main', repo: { id: 5 } }
  })
  const graphql = (query: string): unknown => {
    const numbers = [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map(([, number]) => number)
    if (numbers.length) {
      const state = pr?.merged_at ? 'MERGED' : String(pr?.state).toUpperCase()
      return {
        data: {
          repository: Object.fromEntries(
            numbers.map((number) => [`pr${number}`, { number: Number(number), state }])
          )
        }
      }
    }
    if (query.includes('viewerMergeBodyText'))
      return {
        data: {
          repository: {
            pullRequest: {
              viewerMergeHeadlineText: 'Feature (#42)',
              viewerMergeBodyText:
                '* implementation\n\nCo-authored-by: Alice <alice@example.com>\nCo-authored-by: Claude <noreply@anthropic.com>'
            }
          }
        }
      }
    const enable = query.includes('enablePullRequestAutoMerge')
    if (enable && refuseAutoMerge) throw new GitHubError('Pull request is in clean status')
    pr = { ...pr, auto_merge: enable ? { merge_method: 'squash' } : null }
    return { data: {} }
  }
  const fetcher = jest.fn(async (args: string[], input?: string): Promise<string> => {
    if (args[0] !== 'api') return ''
    if (args[4] !== 'GET') {
      const body = JSON.parse(input ?? '{}')
      writes.push({ path: args[5], method: args[4], body })
      if (args[5] === 'graphql') return JSON.stringify(graphql(body.query))
      if (args[5].endsWith('/pulls/42/merge')) {
        pr = { ...pr, state: 'closed', merged_at: new Date().toISOString() }
        return JSON.stringify({ merged: true })
      }
    }
    const path = new URL(args[5], 'https://api.github.com').pathname
    if (path === '/user')
      return JSON.stringify({
        id: currentAccount.id,
        login: currentAccount.login,
        avatar_url: currentAccount.avatarUrl
      })
    if (failRead) throw new GitHubError('GitHub request failed')
    let response: unknown
    if (path.endsWith('/pulls') && args[4] === 'POST') {
      postCount++
      pr = remotePr()
      if (timeoutCreation) throw new Error('network timeout after successful creation')
      response = pr
    } else if (path.endsWith('/pulls'))
      response = args.includes('--slurp') ? [pr ? [pr] : []] : pr ? [pr] : []
    else if (path.endsWith('/pulls/42')) response = pr
    else if (path.includes('/git/ref/heads/')) response = { object: { sha: head } }
    else if (path.endsWith('/branches'))
      response = [[{ name: defaultBranch }], [{ name: 'release/next' }]]
    else if (path.includes('/branches/')) response = { name: 'main' }
    else
      response = {
        id: 5,
        name: 'repo',
        owner: { login: 'octocat' },
        default_branch: defaultBranch,
        permissions: { push: true },
        ...repositoryFlags
      }
    return JSON.stringify(response)
  })
  const workspace = new GitHubWorkspace()
  const push = jest.spyOn(workspace, 'push').mockResolvedValue()
  const client = new GitHubClient(fetcher)
  const service = createService({ store, client, projects, persistence }, { ...options, workspace })
  const binding = await service.request({
    action: 'bind',
    projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: false,
    pushTimeoutMinutes: 5
  })
  expect(binding.ok).toBe(true)
  expect((await store.read()).projects[projectId].pushTimeoutMinutes).toBe(5)
  return {
    service,
    client,
    store,
    persistence,
    projects,
    projectId,
    workItemId,
    cwd,
    git,
    head,
    push,
    setPr: (value: Record<string, unknown>) => {
      pr = value
    },
    remotePr,
    failRead: () => {
      failRead = true
    },
    timeoutCreation: () => {
      timeoutCreation = true
    },
    postCount: () => postCount,
    switchAccount: (id) => {
      currentAccount = { ...account, id }
    },
    setRepository: (flags) => {
      repositoryFlags = flags
    },
    refuseAutoMerge: () => {
      refuseAutoMerge = true
    },
    writes
  }
}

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
  expect(paths()).toEqual(['/repos/octocat/repo/pulls/42'])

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

test('concurrent publication readiness checks do not start summary agents or cache empty descriptions', async () => {
  const f = await fixture()
  const request = {
    action: 'preview',
    projectId: f.projectId,
    workItemId: f.workItemId,
    metadataOnly: true
  } as const
  const replies = await Promise.all([f.service.request(request), f.service.request(request)])
  for (const reply of replies)
    expect(reply).toMatchObject({ ok: true, preview: { body: '', commits: [{ hash: f.head }] } })
  expect(summarize).not.toHaveBeenCalled()
  const preview = await f.service.request({ ...request, metadataOnly: undefined })
  expect(preview).toMatchObject({
    ok: true,
    preview: { body: expect.stringContaining('Implemented the requested feature.') }
  })
  expect(summarize).toHaveBeenCalledTimes(1)
  const busy = createService(f, {
    ...options,
    runActive: () => true
  })
  expect(await busy.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Wait for active implementation')
  })
})

test('accepted Work Item publishes, creates a draft PR, recovers a timeout, and deduplicates retries', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  expect(preview.ok && preview.preview?.commits.map(({ title }) => title)).toContain(
    'implementation'
  )
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  expect(summarize).toHaveBeenCalledWith(
    expect.objectContaining({ implementation: 'Feature implemented', review: 'Reviewed' })
  )
  expect(preview.preview.body).toContain('Implemented the requested feature.')
  expect(preview.preview.body).toContain('Reviewed compliance and fulfillment.')
  expect(preview.preview.body).not.toContain('Feature implemented')
  expect(preview.preview.commits).toEqual([
    {
      hash: f.head,
      title: 'implementation',
      files: [{ path: 'example.txt', added: 1, removed: 1 }]
    }
  ])
  expect(preview.preview.defaultTargetBranch).toBe('main')
  const approval = preview.preview.approval
  expect(await f.service.request({ action: 'publish', ...context, approval })).toMatchObject({
    ok: true
  })
  expect(f.push).toHaveBeenCalledWith(f.cwd, approval)
  f.timeoutCreation()
  const create = {
    action: 'createPullRequest' as const,
    baseBranch: 'main',
    ...context,
    approval,
    title: 'Feature',
    body: 'Description',
    draft: true
  }
  const reply = await f.service.request(create)
  expect(githubReplySchema(create).parse(reply)).toMatchObject({
    ok: true,
    pullRequest: { number: 42, draft: true }
  })
  expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
  expect(summarize).toHaveBeenCalledTimes(1)
  expect(f.postCount()).toBe(1)
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  f.failRead()
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: false,
    pullRequest: { number: 42, state: 'merged' }
  })
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  const item = state.value.workItems[0]
  expect(item.timeline.slice(-4).map(({ type }) => type)).toEqual([
    'changes_pushed_to_github',
    'pull_request_created',
    'pull_request_merged',
    'task_completed'
  ])
  expect(getWorkItemLifecycle(item.timeline)).toBe('completed')
})

test('publication rejects dirty changes, unaccepted commits, wrong accounts, and mismatched Project IDs', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await writeFile(join(f.cwd, 'example.txt'), 'unaccepted')
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed since acceptance') })
  await f.git(f.cwd, 'add', '.')
  await f.git(
    f.cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'unaccepted'
  )
  expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({ ok: false })
  f.switchAccount(2)
  await f.service.request({ action: 'account' })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: false,
    error: expect.stringContaining('another GitHub account')
  })
  expect(
    await f.service.request({ action: 'syncWorkItem', ...context, projectId: randomUUID() })
  ).toMatchObject({ ok: false })
  expect(f.push).not.toHaveBeenCalled()
})

test('explicit linking rejects PRs for another repository or branch', async () => {
  const f = await fixture()
  f.setPr({ ...f.remotePr(), head: { ref: 'other', sha: f.head, repo: { id: 5 } } })
  expect(
    await f.service.request({
      action: 'linkPullRequest',
      projectId: f.projectId,
      workItemId: f.workItemId,
      number: 42
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('does not belong') })
  expect((await f.store.read()).workItems[f.workItemId]).toBeUndefined()
})

test('PR discovery reads the latest pull requests without linking and marks only matching task branches linkable', async () => {
  const f = await fixture()
  const matching = f.remotePr()
  const options = [
    matching,
    { ...matching, number: 43, head: { ref: 'other', sha: f.head, repo: { id: 5 } } },
    {
      ...matching,
      number: 44,
      state: 'closed',
      merged_at: '2026-01-01T00:00:00Z',
      head: { ref: 'cubit/feature', sha: f.head, repo: { id: 9 } }
    }
  ]
  const read = f.client.api.bind(f.client)
  const list = jest
    .spyOn(f.client, 'api')
    .mockImplementation(async (path, ...rest) =>
      path.includes('/pulls?') ? options : read(path, ...rest)
    )
  const paginate = jest.spyOn(f.client, 'paginate')
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const before = await f.store.read()
  expect(await f.service.request({ action: 'pullRequests', ...context })).toMatchObject({
    ok: true,
    pullRequests: [
      { number: 42, title: 'Feature', headBranch: 'cubit/feature', state: 'open', linkable: true },
      { number: 43, headBranch: 'other', linkable: false },
      { number: 44, state: 'merged', linkable: false }
    ]
  })
  expect(list).toHaveBeenCalledWith(
    '/repos/octocat/repo/pulls?state=all&sort=updated&direction=desc&per_page=100',
    expect.anything()
  )
  expect(paginate).not.toHaveBeenCalled()
  expect(await f.store.read()).toEqual(before)
  expect(f.push).not.toHaveBeenCalled()
  list.mockRestore()
  f.switchAccount(2)
  await f.service.request({ action: 'account' })
  const denied = jest.spyOn(f.client, 'api')
  expect(await f.service.request({ action: 'pullRequests', ...context })).toMatchObject({
    ok: false
  })
  expect(denied).not.toHaveBeenCalled()
})

test('PR discovery finds the pull request of the task branch behind many newer ones', async () => {
  const f = await fixture()
  const matching = f.remotePr()
  const newer = Array.from({ length: 100 }, (_, index) => ({
    ...matching,
    number: 100 + index,
    head: { ref: `other-${index}`, sha: f.head, repo: { id: 5 } }
  }))
  const read = f.client.api.bind(f.client)
  const api = jest
    .spyOn(f.client, 'api')
    .mockImplementation(async (path, ...rest) =>
      path.includes('/pulls?')
        ? path.includes('head=octocat%3Acubit%2Ffeature')
          ? [matching]
          : newer
        : read(path, ...rest)
    )
  const reply = await f.service.request({
    action: 'pullRequests',
    projectId: f.projectId,
    workItemId: f.workItemId
  })
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.pullRequests).toHaveLength(101)
  expect(reply.pullRequests.filter(({ linkable }) => linkable)).toMatchObject([{ number: 42 }])
  expect(api.mock.calls.filter(([path]) => path.includes('/pulls?'))).toHaveLength(2)
})

test('PR discovery reports an empty repository and preserves failures for retry', async () => {
  const f = await fixture()
  const request = { action: 'pullRequests', projectId: f.projectId, workItemId: f.workItemId }
  expect(await f.service.request(request)).toEqual({ ok: true, pullRequests: [] })
  f.failRead()
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: 'GitHub request failed'
  })
  expect(f.push).not.toHaveBeenCalled()
})

test('a changed remote invalidates an existing publication preview', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await f.git(f.cwd, 'remote', 'set-url', 'origin', 'https://github.com/octocat/other.git')
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('push remote changed') })
  expect(f.push).not.toHaveBeenCalled()
})

test('a disconnected Work Item displays setup guidance while preserving its local branch', async () => {
  const f = await fixture()
  await f.service.request({ action: 'unbind', projectId: f.projectId })
  expect(
    await f.service.request({
      action: 'syncWorkItem',
      projectId: f.projectId,
      workItemId: f.workItemId
    })
  ).toMatchObject({
    ok: true,
    connected: false,
    branch: 'cubit/feature',
    pullRequest: null,
    message: expect.stringContaining('settings')
  })
})

test('a changed repository binding invalidates approval and publication locks account changes', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  await f.store.update((state) => ({
    ...state,
    projects: {
      ...state.projects,
      [f.projectId]: { ...state.projects[f.projectId], baseBranch: 'develop' }
    }
  }))
  expect(
    await f.service.request({ action: 'publish', ...context, approval: preview.preview.approval })
  ).toMatchObject({ ok: false, error: expect.stringContaining('details changed') })
  expect(f.push).not.toHaveBeenCalled()
  await f.store.update((state) => ({
    ...state,
    projects: { ...state.projects, [f.projectId]: preview.preview!.approval.binding }
  }))
  let finish!: () => void
  let started!: () => void
  const pushing = new Promise<void>((resolve) => {
    started = resolve
  })
  f.push.mockImplementation(() => {
    started()
    return new Promise<void>((resolve) => {
      finish = resolve
    })
  })
  const publication = f.service.request({
    action: 'publish',
    ...context,
    approval: preview.preview.approval
  })
  await pushing
  expect(await f.service.request({ action: 'unbind', projectId: f.projectId })).toMatchObject({
    ok: false,
    error: expect.stringContaining('action is running')
  })
  finish()
  expect(await publication).toMatchObject({ ok: true })
  expect((await f.store.read()).projects[f.projectId].accountId).toBe(account.id)
})

test('PR creation uses a per-request target, validates it, and leaves Project settings unchanged', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  const create = {
    action: 'createPullRequest' as const,
    ...context,
    approval: preview.preview.approval,
    baseBranch: 'release/next',
    title: 'Feature',
    body: 'Description',
    draft: true
  }
  expect(await f.service.request({ ...create, baseBranch: create.approval.branch })).toMatchObject({
    ok: false,
    error: expect.stringContaining('different')
  })
  const api = jest.spyOn(f.client, 'api')
  expect(await f.service.request(create)).toMatchObject({ ok: true })
  expect(api).toHaveBeenCalledWith(
    '/repos/octocat/repo/pulls',
    expect.anything(),
    expect.objectContaining({ base: 'release/next' })
  )
  expect((await f.store.read()).projects[f.projectId].baseBranch).toBe('main')
})

test('preview uses the preferred target and falls back to the Project default without a source branch', async () => {
  const f = await fixture()
  expect((await f.projects.request({ action: 'state' })).workItems[0].workspace?.sourceBranch).toBe(
    'main'
  )
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  for (const sourceBranch of ['release/next', undefined]) {
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          workspace: { ...item.workspace!, sourceBranch }
        }))
      }
    }))
    expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
      ok: true,
      preview: { defaultTargetBranch: 'main' }
    })
    let preference: Preferences['github.pullRequestTarget'] = 'project-default'
    const service = createService(f, {
      ...options,
      pullRequestTarget: () => preference
    })
    for (const mode of ['project-default', 'work-item-source', 'project-default'] as const) {
      preference = mode
      expect(await service.request({ action: 'preview', ...context })).toMatchObject({
        ok: true,
        preview: {
          defaultTargetBranch: mode === 'work-item-source' ? (sourceBranch ?? 'main') : 'main'
        }
      })
    }
  }
})

test('PR observations record draft, review, closure and merge once across refreshes and restarts', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr(f.remotePr())
  expect(
    await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  ).toMatchObject({ ok: true })
  const service = createService(f, options)
  const refresh = async (): Promise<void> => {
    const replies = await Promise.all([
      service.request({ action: 'syncWorkItem', ...context }),
      service.request({ action: 'syncWorkItem', ...context })
    ])
    expect(replies.every((reply) => reply.ok)).toBe(true)
  }
  await refresh()
  const changed = jest.fn()
  f.persistence.onSaved((state, previous) => {
    if (state.workItems !== previous.workItems) changed(state)
  })
  for (const draft of [false, true, false]) {
    f.setPr({ ...f.remotePr(), draft })
    await refresh()
  }
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed' })
  await refresh()
  let state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('review')
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed', merged_at: new Date().toISOString() })
  await refresh()
  await f.service.request({ action: 'syncWorkItem', ...context })
  state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(state.value.workItems[0].timeline.slice(-7).map(({ type }) => type)).toEqual([
    'pull_request_created',
    'pull_request_ready_for_review',
    'pull_request_moved_to_draft',
    'pull_request_ready_for_review',
    'pull_request_closed',
    'pull_request_merged',
    'task_completed'
  ])
  expect(getWorkItemLifecycle(state.value.workItems[0].timeline)).toBe('completed')
  expect(changed).toHaveBeenCalledTimes(5)
  expect(getWorkItemLifecycle(changed.mock.lastCall![0].workItems[0].timeline)).toBe('completed')
})

test('discovering an already merged PR completes the task without duplicate events', async () => {
  const f = await fixture()
  const request = { action: 'syncWorkItem', projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(state.value.workItems[0].timeline.slice(-3).map(({ type }) => type)).toEqual([
    'pull_request_created',
    'pull_request_merged',
    'task_completed'
  ])
})

test('failed pushes do not record publication and repeated pushes of the same SHA record it once', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  const request = { action: 'publish', ...context, approval: preview.preview.approval }
  f.push.mockRejectedValueOnce(new Error('push rejected'))
  expect(await f.service.request(request)).toMatchObject({ ok: false })
  let state = await f.persistence.load()
  expect(state.ok && state.value.workItems[0].timeline.at(-1)?.type).toBe('review_prepared')
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  expect(await f.service.request(request)).toMatchObject({ ok: true })
  state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  expect(
    state.value.workItems[0].timeline.filter(({ type }) => type === 'changes_pushed_to_github')
  ).toHaveLength(1)
})

test('publication requires matching timestamps between the prepared event and Review result', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: item.timeline.map((entry) =>
          entry.type === 'review_prepared'
            ? { ...entry, timestamp: new Date(Date.parse(entry.timestamp) + 1).toISOString() }
            : entry
        )
      }))
    }
  }))
  expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
    ok: false,
    reviewRequired: true,
    error: expect.stringContaining('Prepare the completed Review')
  })
})

test('publication requires a prepared Review for the current Review Run', async () => {
  const f = await fixture()
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: item.timeline.filter(({ type }) => type !== 'review_prepared')
      }))
    }
  }))
  expect(
    await f.service.request({ action: 'preview', projectId: f.projectId, workItemId: f.workItemId })
  ).toMatchObject({ ok: false, error: expect.stringContaining('Prepare the completed Review') })
  expect(f.push).not.toHaveBeenCalled()
})

test.each(['missing', 'failed'] as const)(
  'explicit review override permits a PR with %s review and preserves acceptance',
  async (reviewStatus) => {
    const f = await fixture()
    const context = { projectId: f.projectId, workItemId: f.workItemId }
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: [],
        workItems: state.workItems.map((item) => ({
          ...item,
          reviewRuns:
            reviewStatus === 'missing'
              ? []
              : item.reviewRuns.map((run) => ({ ...run, status: 'failed' as const })),
          timeline: item.timeline.filter(({ type }) => type !== 'review_prepared')
        }))
      }
    }))
    expect(await f.service.request({ action: 'preview', ...context })).toMatchObject({
      ok: false,
      reviewRequired: true
    })
    const preview = await f.service.request({ action: 'preview', ...context, skipReview: true })
    if (!preview.ok || !preview.preview) throw new Error('Missing override preview')
    expect(preview.preview.approval.skipReview).toBe(true)
    expect(preview.preview.body).toContain(
      'Opened without a successful review by explicit user confirmation.'
    )
    const create = {
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Unreviewed feature',
      body: preview.preview.body,
      draft: true
    } as const
    const regularApproval = { ...create.approval }
    delete regularApproval.skipReview
    expect(await f.service.request({ ...create, approval: regularApproval })).toMatchObject({
      ok: false,
      reviewRequired: true
    })
    expect(f.postCount()).toBe(0)
    expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
    expect(f.push).not.toHaveBeenCalled()
    await f.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          timeline: item.timeline.filter(({ type }) => type !== 'implementation_accepted')
        }))
      }
    }))
    expect(
      await f.service.request({ action: 'preview', ...context, skipReview: true })
    ).toMatchObject({ ok: false })
  }
)

test('review override cannot bypass an unpublished branch or unaccepted local edits', async () => {
  const f = await fixture()
  const request = {
    action: 'preview',
    projectId: f.projectId,
    workItemId: f.workItemId,
    skipReview: true
  } as const
  const original = f.client.api.bind(f.client)
  const api = jest.spyOn(f.client, 'api').mockImplementation((path, schema, body) => {
    if (path.includes('/git/ref/heads/')) return Promise.reject(new GitHubError('Not found'))
    return original(path, schema, body)
  })
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Publish the Work Item branch')
  })
  api.mockRestore()
  await writeFile(join(f.cwd, 'unaccepted.txt'), 'Unaccepted edits')
  expect(await f.service.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('branch has changed since acceptance')
  })
  expect(f.push).not.toHaveBeenCalled()
  expect(f.postCount()).toBe(0)
})

async function timelineTypes(f: GitHubFixture, count: number): Promise<string[]> {
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  return state.value.workItems[0].timeline.slice(-count).map(({ type }) => type)
}

test('Merge uses GitHub’s message without agent credits, pins the head, and completes the Work Item', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merge = {
    action: 'mergePullRequest' as const,
    ...context,
    method: 'squash' as const,
    headCommit: f.head
  }
  expect(await f.service.request(merge)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Branch protection')
  })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'clean' })
  expect(await f.service.request({ ...merge, headCommit: 'b'.repeat(40) })).toMatchObject({
    ok: false,
    error: expect.stringContaining('changed')
  })
  expect(await f.service.request(merge)).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  expect(f.writes.find(({ path }) => path.endsWith('/merge'))).toEqual({
    path: '/repos/octocat/repo/pulls/42/merge',
    method: 'PUT',
    body: {
      merge_method: 'squash',
      sha: f.head,
      commit_title: 'Feature (#42)',
      commit_message: '* implementation\n\nCo-authored-by: Alice <alice@example.com>'
    }
  })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a merge completes the Work Item once although GitHub still reports the PR as open', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const open = { ...f.remotePr(), draft: false, mergeable_state: 'clean' }
  f.setPr(open)
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const api = f.client.api.bind(f.client)
  jest.spyOn(f.client, 'api').mockImplementation(async (path, schema, body, method) => {
    const reply = await api(path, schema, body, method)
    if (path.endsWith('/merge')) f.setPr(open)
    return reply
  })
  expect(
    await f.service.request({
      action: 'mergePullRequest',
      ...context,
      method: 'squash',
      headCommit: f.head
    })
  ).toMatchObject({ ok: true, pullRequest: { state: 'merged' } })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  f.setPr({ ...open, state: 'closed', merged_at: new Date().toISOString() })
  await f.service.request({ action: 'syncWorkItem', ...context })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a Project check finds merges with one request for all open PRs and records them once', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const request = { action: 'syncProject', projectId: f.projectId } as const
  const api = jest.spyOn(f.client, 'api')
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(api).not.toHaveBeenCalled()

  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  // Further cards with an open pull request.
  const others = [43, 44].map((number) => ({ id: randomUUID(), number }))
  await f.persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: [
        ...state.workItems,
        ...others.map(({ id }) => ({ ...state.workItems[0], id, workspace: null }))
      ]
    }
  }))
  await f.store.update((state) => {
    const link = state.workItems[f.workItemId]
    const added = others.map(({ id, number }) => [
      id,
      { ...link, number, cached: { ...link.cached!, number } }
    ])
    return { ...state, workItems: { ...state.workItems, ...Object.fromEntries(added) } }
  })
  api.mockClear()
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(api.mock.calls.map(([path]) => path)).toEqual(['graphql'])

  // Closing and reopening does not end the checks.
  f.setPr({ ...f.remotePr(), draft: false, state: 'closed' })
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect((await f.store.read()).workItems[f.workItemId].cached?.state).toBe('closed')

  f.setPr({ ...f.remotePr(), draft: false, state: 'closed', merged_at: new Date().toISOString() })
  await Promise.all([f.service.request(request), f.service.request(request)])
  await f.service.request(request)
  const state = await f.persistence.load()
  if (!state.ok) throw new Error('Missing state')
  const { timeline } = state.value.workItems.find(({ id }) => id === f.workItemId)!
  expect(getWorkItemLifecycle(timeline)).toBe('completed')
  expect(timeline.filter(({ type }) => type === 'task_completed')).toHaveLength(1)
})

test('a Project check uses a partial answer and says when recording a merge failed', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const request = { action: 'syncProject', projectId: f.projectId } as const
  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merged = { state: 'closed', merged_at: new Date().toISOString() }
  // GitHub CLI fails when GitHub cannot resolve one of the pull requests, but prints the others.
  const api = f.client.api.bind(f.client)
  const answer = (repository: unknown): void => {
    jest.spyOn(f.client, 'api').mockImplementation(async (path, schema, body, method) => {
      if (path !== 'graphql') return api(path, schema, body, method)
      throw new GitHubError('Could not resolve to a PullRequest', 'failed', {
        output: JSON.stringify({ data: { repository } })
      })
    })
  }
  answer(null)
  expect(await f.service.request(request)).toEqual({
    ok: false,
    error: 'Could not resolve to a PullRequest'
  })
  answer({ pr42: { number: 42, state: 'MERGED' }, pr43: null })
  f.setPr({ ...f.remotePr(), ...merged, head: { ref: 'renamed', sha: f.head, repo: { id: 5 } } })
  expect(await f.service.request(request)).toEqual({
    ok: false,
    error: expect.stringContaining('does not belong')
  })
  f.setPr({ ...f.remotePr(), ...merged })
  expect(await f.service.request(request)).toEqual({ ok: true })
  expect(await timelineTypes(f, 2)).toEqual(['pull_request_merged', 'task_completed'])
})

test('a Project check tells the views only when the state of a pull request changed', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const changed = jest.fn()
  const service = createService(f, options, changed)
  const request = { action: 'syncProject', projectId: f.projectId } as const
  f.setPr({ ...f.remotePr(), draft: false })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  expect(await service.request(request)).toEqual({ ok: true })
  // GraphQL already knows about the merge, but reading the pull request still says open.
  jest
    .spyOn(f.client, 'query')
    .mockResolvedValueOnce({ data: { repository: { pr42: { number: 42, state: 'MERGED' } } } })
  expect(await service.request(request)).toEqual({ ok: true })
  expect(changed).not.toHaveBeenCalled()
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  await service.request(request)
  await service.request(request)
  expect(changed).toHaveBeenCalledTimes(1)
})

test('Merge keeps GitHub’s message when credit removal is off and rejects disallowed methods', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const service = createService(f, { ...options, removeCredits: () => false })
  f.setRepository({ allow_rebase_merge: false })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'unstable' })
  await service.request({ action: 'linkPullRequest', number: 42, ...context })
  const merge = { action: 'mergePullRequest' as const, ...context, headCommit: f.head }
  expect(await service.request({ ...merge, method: 'rebase' })).toMatchObject({
    ok: false,
    error: expect.stringContaining('does not allow')
  })
  expect(await service.request({ ...merge, method: 'merge' })).toMatchObject({ ok: true })
  expect(f.writes.find(({ path }) => path.endsWith('/merge'))?.body).toEqual({
    merge_method: 'merge',
    sha: f.head
  })
  expect(f.writes.some(({ path }) => path === 'graphql')).toBe(false)
})

test('per-PR auto-merge requires repository support and a Review of the current head', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({ action: 'linkPullRequest', number: 42, ...context })
  const toggle = { action: 'setAutoMerge' as const, ...context, headCommit: f.head }
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Allow auto-merge')
  })
  f.setRepository({ allow_auto_merge: true })
  const unreviewed = 'c'.repeat(40)
  f.setPr({
    ...f.remotePr(),
    draft: false,
    mergeable_state: 'blocked',
    head: { ref: 'cubit/feature', sha: unreviewed, repo: { id: 5 } }
  })
  expect(
    await f.service.request({ ...toggle, enabled: true, headCommit: unreviewed })
  ).toMatchObject({ ok: false, error: expect.stringContaining('successful Review') })
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  expect(await f.service.request({ action: 'syncWorkItem', ...context })).toMatchObject({
    ok: true,
    merge: { autoMergeAllowed: true, defaultMethod: 'squash', reviewedCommit: f.head }
  })
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: true,
    pullRequest: { autoMerge: true }
  })
  expect(await f.service.request({ ...toggle, enabled: false })).toMatchObject({
    ok: true,
    pullRequest: { autoMerge: false }
  })
  expect(await timelineTypes(f, 2)).toEqual([
    'pull_request_auto_merge_enabled',
    'pull_request_auto_merge_disabled'
  ])
  f.refuseAutoMerge()
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'clean' })
  expect(await f.service.request({ ...toggle, enabled: true })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' },
    message: expect.stringContaining('merged')
  })
})

test('Project auto-merge is enabled on reviewed PRs, PR bodies lose agent credits, and GitHub cancellation is recorded', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const bind = {
    action: 'bind',
    projectId: f.projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: true
  } as const
  expect(await f.service.request(bind)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Allow auto-merge')
  })
  f.setRepository({ allow_auto_merge: true })
  expect(await f.service.request(bind)).toMatchObject({
    ok: true,
    binding: { autoMerge: true, mergeMethod: 'squash' }
  })
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  expect(
    await f.service.request({
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Feature',
      body: 'Description\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      draft: false
    })
  ).toMatchObject({ ok: true, pullRequest: { autoMerge: true } })
  expect(f.writes.find(({ path }) => path.endsWith('/pulls'))?.body.body).toBe('Description')
  f.setPr({ ...f.remotePr(), auto_merge: null })
  await f.service.request({ action: 'syncWorkItem', ...context })
  expect(await timelineTypes(f, 3)).toEqual([
    'pull_request_created',
    'pull_request_auto_merge_enabled',
    'pull_request_auto_merge_disabled'
  ])
})

test('a PR that cannot be merged automatically is created with an explanation', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  f.setRepository({ allow_auto_merge: true })
  await f.service.request({
    action: 'bind',
    projectId: f.projectId,
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: true,
    pushTimeoutMinutes: 2
  })
  f.refuseAutoMerge()
  const preview = await f.service.request({ action: 'preview', ...context })
  if (!preview.ok) throw new Error('Missing preview')
  expect(
    await f.service.request({
      action: 'createPullRequest',
      ...context,
      approval: preview.preview.approval,
      baseBranch: 'main',
      title: 'Feature',
      body: '',
      draft: false
    })
  ).toMatchObject({
    ok: true,
    pullRequest: { state: 'open', autoMerge: false },
    message: 'Created without auto-merge. Pull request is in clean status'
  })
})
