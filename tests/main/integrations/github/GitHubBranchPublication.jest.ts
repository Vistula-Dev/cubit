import { readWorkItems } from '../../../support/readWorkItems.ts'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { BranchPushes } from '../../../../src/main/integrations/github/BranchPushes'
import { GitHubBranchPublication } from '../../../../src/main/integrations/github/GitHubBranchPublication'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient'
import { GitHubConnection } from '../../../../src/main/integrations/github/GitHubConnection'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { GitHubStore } from '../../../../src/main/integrations/github/GitHubStore'
import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { OperationReceipts } from '../../../../src/main/operations/OperationReceipts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService'
import { ProjectService } from '../../../../src/main/projects/ProjectService'
import type {
  GitHubBinding,
  GitHubReply
} from '../../../../src/shared/integrations/github/contracts'

const execute = promisify(execFile)
const git = async (cwd: string, ...args: string[]): Promise<string> =>
  (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-branch-publication-'))
})
afterEach(async () => {
  jest.restoreAllMocks()
  expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
  expect(directory).toContain('cubit-branch-publication-')
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

interface BranchPublicationFixture {
  repository: string
  remote: string
  cwd: string
  base: string
  branch: string
  projectId: string
  workItemId: string
  binding: GitHubBinding
  store: GitHubStore
  client: GitHubClient
  workspace: GitHubWorkspace
  service: GitHubBranchPublication
  pushes: BranchPushes
  receipts: OperationReceipts
  projects: ProjectService
  persistence: PersistenceService
  switchAccount: (id: number) => void
  activeWorkChanged: jest.Mock
  request: { projectId: string; workItemId: string }
  status: () => Promise<GitHubReply>
  publish: () => Promise<GitHubReply>
}

async function fixture(): Promise<BranchPublicationFixture> {
  const repository = join(directory, 'repository')
  const remote = join(directory, 'remote.git')
  await execute('git', ['init', '-b', 'main', repository])
  await execute('git', ['init', '--bare', remote])
  await writeFile(join(repository, 'base.txt'), 'base')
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
  await git(repository, 'remote', 'add', 'origin', remote)
  const base = await git(repository, 'rev-parse', 'HEAD')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository
  })
  if (!created.ok || !created.project) throw new Error('Project creation failed')
  const projectId = created.project.id
  const item = await projects.request({
    action: 'createWorkItem',
    projectId,
    name: 'Feature',
    description: '',
    assistanceMode: true
  })
  if (!item.ok) throw new Error('Work Item creation failed')
  const workItemId = (await readWorkItems(projects))[0].id
  const cwd = await projects.workspaces.prepare(workItemId)
  const state = await persistence.load()
  if (!state.ok) throw new Error('Project state unavailable')
  const branch = state.value.workItems[0].workspace!.branch
  const store = new GitHubStore(join(directory, 'app'))
  const binding: GitHubBinding = {
    accountId: 1,
    repositoryId: 5,
    owner: 'octocat',
    repository: 'repo',
    remote: 'origin',
    baseBranch: 'main',
    mergeMethod: 'squash',
    autoMerge: false,
    pushTimeoutMinutes: 7
  }
  await store.update((document) => ({ ...document, projects: { [projectId]: binding } }))
  let accountId = 1
  const client = new GitHubClient(async (args) =>
    JSON.stringify(
      args[5].includes('/compare/')
        ? { ahead_by: 1, behind_by: 0, commits: [{ sha: args[5].split('...')[1].split('?')[0] }] }
        : args[5] === '/user'
          ? {
              id: accountId,
              login: 'octocat',
              avatar_url: 'https://avatars.githubusercontent.com/u/1'
            }
          : {
              id: 5,
              name: 'repo',
              owner: { login: 'octocat' },
              default_branch: 'main',
              permissions: { push: true }
            }
    )
  )
  const workspace = new GitHubWorkspace()
  // The service tests use a local bare remote; production target validation is covered separately.
  jest.spyOn(workspace, 'pushTarget').mockResolvedValue(remote)
  const activeWorkChanged = jest.fn()
  const connection = new GitHubConnection(store, client, projects)
  const receipts = new OperationReceipts(join(directory, 'app'))
  const pushes = new BranchPushes(store, client, connection, projects, persistence, receipts, {
    workspace,
    validate: async () => {},
    changed: () => {},
    activeWorkChanged,
    ended: () => {}
  })
  const service = new GitHubBranchPublication(client, connection, projects, persistence, {
    workspace,
    pushes
  })
  return {
    repository,
    remote,
    cwd,
    base,
    branch,
    projectId,
    workItemId,
    binding,
    store,
    client,
    workspace,
    service,
    pushes,
    receipts,
    activeWorkChanged,
    projects,
    persistence,
    switchAccount: (id) => {
      accountId = id
    },
    request: { projectId, workItemId },
    status: () => service.reply({ projectId, workItemId }),
    publish: async () => {
      const headCommit = await git(cwd, 'rev-parse', 'HEAD')
      await pushes.push({ projectId, workItemId, approval: { headCommit, branch, binding } })
      return service.reply({ projectId, workItemId })
    }
  }
}

test('the first push by hand creates the branch with the accepted commit and leaves later changes alone', async () => {
  const f = await fixture()
  expect(await f.status()).toMatchObject({
    ok: true,
    publication: {
      state: 'unpublished',
      remoteCommit: null,
      message: 'This branch exists only on this computer.'
    }
  })
  expect(await git(f.remote, 'for-each-ref')).toBe('')
  await writeFile(join(f.cwd, 'implementation.txt'), 'accepted implementation')
  await git(f.cwd, 'add', '.')
  await git(
    f.cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'accepted'
  )
  const accepted = await git(f.cwd, 'rev-parse', 'HEAD')
  await writeFile(join(f.cwd, 'dirty.txt'), 'still working')
  expect(await f.publish()).toMatchObject({
    ok: true,
    publication: {
      state: 'published',
      ahead: 0,
      behind: 0,
      changedFiles: 1,
      localCommit: accepted,
      remoteCommit: accepted
    }
  })
  expect(await git(f.remote, 'rev-parse', `refs/heads/${f.branch}`)).toBe(accepted)
  expect(await readFile(join(f.cwd, 'dirty.txt'), 'utf8')).toBe('still working')
  await rm(join(f.cwd, 'dirty.txt'))
  expect(await f.status()).toMatchObject({
    publication: {
      state: 'published',
      ahead: 0,
      behind: 0,
      changedFiles: 0,
      localCommit: accepted,
      remoteCommit: accepted
    }
  })
})

test('shared in-flight publication deduplicates windows and status reports publishing without blocking', async () => {
  const f = await fixture()
  let release!: () => void
  let started!: () => void
  const began = new Promise<void>((resolve) => {
    started = resolve
  })
  const original = f.workspace.push.bind(f.workspace)
  const push = jest.spyOn(f.workspace, 'push').mockImplementation(async (...args) => {
    started()
    await new Promise<void>((resolve) => {
      release = resolve
    })
    await original(...args)
  })
  const first = f.publish()
  await began
  const second = f.publish()
  expect(await f.status()).toMatchObject({ publication: { state: 'publishing' } })
  expect(push).toHaveBeenCalledTimes(1)
  expect(f.pushes.activeWork()).toMatchObject([
    { ...f.request, activity: 'pushing', usesRunPlace: false }
  ])
  release()
  expect(await first).toMatchObject({ ok: true, publication: { state: 'published' } })
  expect(await second).toMatchObject({ ok: true, publication: { state: 'published' } })
  expect(f.pushes.activeWork()).toEqual([])
  // Once when the push started and once when it ended.
  expect(f.activeWorkChanged).toHaveBeenCalledTimes(2)
})

test('push hooks are preserved; verified failures, unknown reads, and later manual success are distinct', async () => {
  const f = await fixture()
  const hook = join(f.repository, '.git', 'hooks', 'pre-push')
  await writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  expect(await f.publish()).toMatchObject({
    publication: { state: 'failed', remoteCommit: null }
  })
  expect(f.pushes.activeWork()).toEqual([])
  expect(f.activeWorkChanged).toHaveBeenCalledTimes(2)
  expect(await f.status()).toMatchObject({ publication: { state: 'failed' } })
  const remoteHead = jest
    .spyOn(f.workspace, 'remoteHead')
    .mockRejectedValueOnce(new GitHubError('Network unavailable.'))
  expect(await f.status()).toMatchObject({
    publication: { state: 'failed', error: 'Network unavailable.' }
  })
  remoteHead.mockRestore()
  await rm(hook)
  await f.workspace.push(f.cwd, { binding: f.binding, branch: f.branch, headCommit: f.base })
  expect(await f.status()).toMatchObject({ publication: { state: 'published' } })
  // Reading the branch found the commit of the failed push.
  expect(await f.receipts.list()).toMatchObject([{ state: 'confirmed' }])
})

test('configuration and identity failures preserve local work and never claim verified absence', async () => {
  const f = await fixture()
  const remoteHead = jest
    .spyOn(f.workspace, 'remoteHead')
    .mockRejectedValueOnce(new GitHubError('Network unavailable.'))
  expect(await f.status()).toMatchObject({
    publication: { state: 'unknown', error: 'Network unavailable.' }
  })
  remoteHead.mockRestore()
  const push = jest.spyOn(f.workspace, 'push')
  f.switchAccount(2)
  expect(await f.publish()).toMatchObject({ publication: { state: 'failed' } })
  expect(await f.receipts.list()).toMatchObject([
    { state: 'failed', error: expect.stringContaining('another GitHub account') }
  ])
  f.switchAccount(1)
  await f.store.update((document) => ({ ...document, projects: {} }))
  expect(await f.status()).toMatchObject({
    publication: {
      state: 'failed',
      error: expect.stringContaining('Connect this Project to GitHub')
    }
  })
  expect(push).not.toHaveBeenCalled()
  expect(await git(f.cwd, 'rev-parse', 'HEAD')).toBe(f.base)
})

test('push target validation pins one matching GitHub push URL and rejects changed or multiple destinations', async () => {
  const f = await fixture()
  const workspace = new GitHubWorkspace()
  await git(f.cwd, 'remote', 'set-url', '--push', 'origin', 'git@github.com:octocat/repo.git')
  expect(await workspace.pushTarget(f.cwd, f.binding)).toBe('git@github.com:octocat/repo.git')
  await git(
    f.cwd,
    'remote',
    'set-url',
    '--add',
    '--push',
    'origin',
    'git@github.com:octocat/other.git'
  )
  await expect(workspace.pushTarget(f.cwd, f.binding)).rejects.toThrow('push remote changed')
})

test('compares a commit known only on GitHub without fetching it or updating refs', async () => {
  const f = await fixture()
  await git(f.cwd, 'push', f.remote, 'HEAD:refs/heads/' + f.branch)
  const newer = await git(
    f.remote,
    '-c',
    'user.name=Other',
    '-c',
    'user.email=other@example.com',
    'commit-tree',
    f.base + '^{tree}',
    '-p',
    f.base,
    '-m',
    'Remote only'
  )
  await git(f.remote, 'update-ref', 'refs/heads/' + f.branch, newer)
  const refs = await git(f.cwd, 'show-ref')
  expect(await f.status()).toMatchObject({ publication: { state: 'behind', ahead: 0, behind: 1 } })
  expect(await git(f.cwd, 'show-ref')).toBe(refs)
  await git(
    f.cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'Local only'
  )
  const localRefs = await git(f.cwd, 'show-ref')
  expect(await f.status()).toMatchObject({
    publication: { state: 'diverged', ahead: 1, behind: 1 }
  })
  await expect(git(f.cwd, 'cat-file', '-e', newer)).rejects.toThrow()
  expect(await git(f.cwd, 'show-ref')).toBe(localRefs)
})
