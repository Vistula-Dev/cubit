import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { GitHubAuth } from '../src/main/integrations/github/GitHubAuth'
import { GitHubClient } from '../src/main/integrations/github/GitHubClient'
import { GitHubService } from '../src/main/integrations/github/GitHubService'
import { GitHubStore } from '../src/main/integrations/github/GitHubStore'
import { GitHubWorkspace, parseGitHubRemote } from '../src/main/integrations/github/GitHubWorkspace'
import { PersistenceService } from '../src/main/persistence/PersistenceService'
import { ProjectService } from '../src/main/projects/ProjectService'
import { createWorkItemTimelineEntry } from '../src/shared/workItemTimeline'
import { githubReplySchema, githubRequestSchema } from '../src/shared/integrations/github/contracts'

const execute = promisify(execFile)
const token = 'private-test-token'
const account = { id: 1, login: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1' }
const encryption = {
  isEncryptionAvailable: () => true,
  encryptString: jest.fn((value: string) => Buffer.from(`encrypted:${value}`)),
  decryptString: (value: Buffer) => value.toString().replace('encrypted:', '')
}
let directory: string
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-github-'))
})
afterEach(async () => {
  jest.restoreAllMocks()
  expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
  expect(directory).toContain('cubit-github-')
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

test('GitHub remotes accept HTTPS and SSH and reject credentials, rewrites, and other hosts', () => {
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
    'file:///tmp/repo',
    'https://gitlab.com/o/r'
  ])
    expect(parseGitHubRemote(remote)).toBeNull()
})

test('encrypted credentials persist, expire, and refuse insecure storage', async () => {
  const store = new GitHubStore(directory, encryption)
  await store.update((state) => ({ ...state, account, credential: store.encrypt(token) }))
  expect(await new GitHubStore(directory, encryption).token()).toBe(token)
  expect(await readFile(join(directory, 'integrations/github/state.json'), 'utf8')).not.toContain(
    token
  )
  expect(encryption.encryptString).toHaveBeenCalledWith(token)
  await store.update((state) => ({ ...state, expiresAt: Date.now() - 1 }))
  await expect(store.token()).rejects.toThrow('Connect GitHub')
  const insecure = new GitHubStore(directory, {
    ...encryption,
    getSelectedStorageBackend: () => 'basic_text'
  })
  expect(() => insecure.encrypt(token)).toThrow('OS credential encryption')
})

test('a corrupt integration document is preserved rather than overwritten', async () => {
  const store = new GitHubStore(directory, encryption)
  await store.update((state) => state)
  const path = join(directory, 'integrations/github/state.json')
  await writeFile(path, '{broken')
  await expect(store.update((state) => state)).rejects.toThrow('could not be read')
  expect(await readFile(path, 'utf8')).toBe('{broken')
})

test('device flow respects pending/slow-down responses, stores only the token securely, and signs out', async () => {
  let now = 1_000_000
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  const responses = [
    { device_code: 'secret-device', user_code: 'ABCD-EFGH', expires_in: 900, interval: 5 },
    { error: 'authorization_pending' },
    { error: 'slow_down' },
    { access_token: token, expires_in: 28800 },
    { id: account.id, login: account.login, avatar_url: account.avatarUrl }
  ]
  const fetcher = jest.fn(
    async () => new Response(JSON.stringify(responses.shift()), { status: 200 })
  )
  const store = new GitHubStore(directory, encryption)
  await store.update((state) => ({ ...state, clientId: 'old-user-supplied-id' }))
  const auth = new GitHubAuth(store, new GitHubClient(fetcher), 'Iv1.test')
  await auth.start()
  expect(fetcher).toHaveBeenCalledWith(
    'https://github.com/login/device/code',
    expect.objectContaining({ body: 'client_id=Iv1.test' })
  )
  expect(await auth.status()).toMatchObject({ configured: true })
  expect(await auth.status()).not.toHaveProperty('clientId')
  expect((await auth.status()).device?.userCode).toBe('ABCD-EFGH')
  expect(JSON.stringify(await auth.status())).not.toContain('secret-device')
  await auth.poll()
  expect(fetcher).toHaveBeenCalledTimes(1)
  now += 5000
  await auth.poll()
  now += 5000
  await auth.poll()
  expect((await auth.status()).device?.interval).toBe(10000)
  now += 5000
  await auth.poll()
  expect(fetcher).toHaveBeenCalledTimes(3)
  now += 5000
  await auth.poll()
  expect((await auth.status()).account).toEqual(account)
  expect(await store.token()).toBe(token)
  await auth.signOut()
  expect((await auth.status()).account).toBeNull()
  await expect(store.token()).rejects.toThrow('Connect GitHub')
})

test('sign-out cancels in-flight device authorization', async () => {
  let respond!: (response: Response) => void
  const fetcher = jest.fn(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve
      })
  )
  const store = new GitHubStore(directory, encryption)
  const auth = new GitHubAuth(store, new GitHubClient(fetcher), 'Iv1.test')
  const signingIn = auth.start()
  await auth.signOut()
  respond(
    new Response(
      JSON.stringify({ device_code: 'secret', user_code: 'ABCD', expires_in: 900, interval: 5 })
    )
  )
  await signingIn
  expect((await auth.status()).device).toBeNull()
  expect((await auth.status()).account).toBeNull()
})

test('device-flow setup failures explain the registration requirement without exposing GitHub payloads', async () => {
  const auth = new GitHubAuth(
    new GitHubStore(directory, encryption),
    new GitHubClient(
      async () =>
        new Response(JSON.stringify({ error: 'device_flow_disabled', error_description: token }))
    ),
    'Iv1.test'
  )
  await expect(auth.start()).rejects.toThrow('sign-in is unavailable')
  expect((await auth.status()).device).toBeNull()
})

test('sign-in uses build configuration rather than asking users to provide an application ID', async () => {
  const fetcher = jest.fn(async () => new Response('{}'))
  const auth = new GitHubAuth(new GitHubStore(directory, encryption), new GitHubClient(fetcher), '')
  expect(await auth.status()).toMatchObject({ configured: false })
  await expect(auth.start()).rejects.toThrow('unavailable in this build')
  expect(fetcher).not.toHaveBeenCalled()
  expect(githubRequestSchema.safeParse({ action: 'signIn' }).success).toBe(true)
  expect(
    githubRequestSchema.safeParse({ action: 'signIn', clientId: 'user-supplied-id' }).success
  ).toBe(false)
})

test.each([401, 403, 404, 422, 500])(
  'GitHub HTTP %s never exposes response secrets',
  async (status) => {
    const client = new GitHubClient(async () => new Response(`secret ${token}`, { status }))
    await expect(client.api('/user', token, z.object({}))).rejects.not.toThrow(token)
  }
)

interface GitHubFixture {
  service: GitHubService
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
}

async function fixture(): Promise<GitHubFixture> {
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
  const workItemId = result.workItems[0].id
  const cwd = await projects.prepareWorkItemExecutionDirectory(workItemId)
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
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        timeline: [
          ...item.timeline,
          createWorkItemTimelineEntry({
            type: 'implementation_accepted',
            description: 'Accepted',
            payload: { commit: head, message: 'implementation', output: 'Feature implemented' }
          })
        ]
      }))
    }
  }))
  const store = new GitHubStore(join(directory, 'app'), encryption)
  await store.update((state) => ({ ...state, account, credential: store.encrypt(token) }))
  let pr: Record<string, unknown> | null = null
  let postCount = 0
  let failRead = false
  let timeoutCreation = false
  const remotePr = (): Record<string, unknown> => ({
    number: 42,
    title: 'Feature',
    body: 'Description',
    html_url: 'https://github.com/octocat/repo/pull/42',
    state: 'open',
    draft: true,
    merged_at: null,
    head: { ref: 'cubit/feature', sha: head, repo: { id: 5 } },
    base: { ref: 'main', repo: { id: 5 } }
  })
  const fetcher = jest.fn(
    async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const path = new URL(String(url)).pathname
      if (failRead) throw new Error(`private ${token}`)
      let response: unknown
      if (path.endsWith('/pulls') && init?.method === 'POST') {
        postCount++
        pr = remotePr()
        if (timeoutCreation) throw new Error('network timeout after successful creation')
        response = pr
      } else if (path.endsWith('/pulls')) response = pr ? [pr] : []
      else if (path.endsWith('/pulls/42')) response = pr
      else if (path.includes('/git/ref/heads/')) response = { object: { sha: head } }
      else if (path.includes('/branches/')) response = { name: 'main' }
      else
        response = {
          id: 5,
          name: 'repo',
          owner: { login: 'octocat' },
          default_branch: 'main',
          permissions: { push: true }
        }
      return new Response(JSON.stringify(response), { status: 200 })
    }
  )
  const workspace = new GitHubWorkspace()
  const push = jest.spyOn(workspace, 'push').mockResolvedValue()
  const service = new GitHubService(
    store,
    new GitHubClient(fetcher),
    projects,
    persistence,
    workspace
  )
  const binding = await service.request({
    action: 'bind',
    projectId,
    remote: 'origin',
    baseBranch: 'main'
  })
  expect(binding.ok).toBe(true)
  return {
    service,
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
    postCount: () => postCount
  }
}

test('accepted Work Item publishes, creates a draft PR, recovers a timeout, and deduplicates retries', async () => {
  const f = await fixture()
  const context = { projectId: f.projectId, workItemId: f.workItemId }
  const preview = await f.service.request({ action: 'preview', ...context })
  expect(preview.ok && preview.preview?.commits).toContain('implementation')
  if (!preview.ok || !preview.preview) throw new Error('Missing preview')
  const approval = preview.preview.approval
  expect(await f.service.request({ action: 'publish', ...context, approval })).toMatchObject({
    ok: true
  })
  expect(f.push).toHaveBeenCalledWith(f.cwd, approval, token)
  f.timeoutCreation()
  const create = {
    action: 'createPullRequest' as const,
    ...context,
    approval,
    title: 'Feature',
    body: 'Description',
    draft: true
  }
  const reply = await f.service.request(create)
  expect(githubReplySchema.parse(reply)).toMatchObject({
    ok: true,
    pullRequest: { number: 42, draft: true }
  })
  expect(await f.service.request(create)).toMatchObject({ ok: true, pullRequest: { number: 42 } })
  expect(f.postCount()).toBe(1)
  f.setPr({ ...f.remotePr(), state: 'closed', merged_at: new Date().toISOString() })
  expect(await f.service.request({ action: 'workItem', ...context })).toMatchObject({
    ok: true,
    pullRequest: { state: 'merged' }
  })
  f.failRead()
  expect(await f.service.request({ action: 'workItem', ...context })).toMatchObject({
    ok: false,
    pullRequest: { number: 42, state: 'merged' }
  })
  const state = await f.persistence.load()
  expect(state.ok && state.value.workItems[0].timeline.at(-1)?.type).toBe('implementation_accepted')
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
  await f.store.update((state) => ({ ...state, account: { ...account, id: 2 } }))
  expect(await f.service.request({ action: 'workItem', ...context })).toMatchObject({
    ok: false,
    error: expect.stringContaining('another GitHub account')
  })
  expect(
    await f.service.request({ action: 'workItem', ...context, projectId: randomUUID() })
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
  await f.service.request({ action: 'signOut' })
  expect(
    await f.service.request({
      action: 'workItem',
      projectId: f.projectId,
      workItemId: f.workItemId
    })
  ).toMatchObject({
    ok: true,
    connected: false,
    branch: 'cubit/feature',
    pullRequest: null,
    message: expect.stringContaining('Settings')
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
  expect(await f.service.request({ action: 'signOut' })).toMatchObject({
    ok: false,
    error: expect.stringContaining('action is running')
  })
  finish()
  expect(await publication).toMatchObject({ ok: true })
  expect((await f.store.read()).account?.id).toBe(account.id)
})
