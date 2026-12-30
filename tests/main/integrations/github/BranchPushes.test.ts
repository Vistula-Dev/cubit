import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { BranchPushes } from '../../../../src/main/integrations/github/BranchPushes.ts'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient.ts'
import { GitHubConnection } from '../../../../src/main/integrations/github/GitHubConnection.ts'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError.ts'
import { GitHubStore } from '../../../../src/main/integrations/github/GitHubStore.ts'
import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { OperationReceipts } from '../../../../src/main/operations/OperationReceipts.ts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../../src/main/projects/ProjectService.ts'
import type {
  GitHubApproval,
  GitHubBinding,
  GitHubPush
} from '../../../../src/shared/integrations/github/contracts.ts'
import type { OperationReceipt } from '../../../../src/shared/operationReceipt.ts'
import { readWorkItems } from '../../../support/readWorkItems.ts'
import { waitFor } from '../../../support/waitFor.ts'

const execute = promisify(execFile)
const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
const git = async (cwd: string, ...args: string[]): Promise<string> =>
  (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()

/** A GitHub repository on this computer, whose connection the test can cut. */
class LocalGitHub extends GitHubWorkspace {
  offline = false
  /** Cuts the connection after GitHub received the commit and before it answered. */
  losesAnswer = false
  pushed: string[] = []
  /** Runs before each push leaves. */
  beforePush: () => Promise<void> = async () => {}
  private readonly remote: string

  constructor(remote: string) {
    super()
    this.remote = remote
  }

  override async pushTarget(): Promise<string> {
    return this.remote
  }

  override remoteHead(...args: Parameters<GitHubWorkspace['remoteHead']>): Promise<string | null> {
    if (this.offline) throw new GitHubError('Could not verify the remote branch.')
    return super.remoteHead(...args)
  }

  override async push(cwd: string, approval: GitHubApproval): Promise<void> {
    this.pushed.push(approval.headCommit)
    await this.beforePush()
    await super.push(cwd, approval)
    if (!this.losesAnswer) return
    this.offline = true
    throw new GitHubError('Push did not complete.')
  }
}

interface Cubit {
  pushes: BranchPushes
  receipts: OperationReceipts
  /** Every state that the windows were sent. */
  shown: GitHubPush[][]
}

interface Item {
  projectId: string
  workItemId: string
  cwd: string
  branch: string
  base: string
}

interface Fixture extends Cubit {
  github: LocalGitHub
  remote: string
  item: Item
  addItem: (name: string) => Promise<Item>
  commit: (item: Item, name: string) => Promise<string>
  push: (item: Item, headCommit: string, createsBranch?: boolean) => Promise<unknown>
  /** Starts Cubit again with the same saved data. */
  restart: () => Cubit
  refuse: (reason: string | null, kind?: GitHubError['kind']) => void
  /** Connects the Project to another repository on GitHub. */
  reconnect: (repositoryId: number) => Promise<void>
  receipt: (cubit?: Cubit) => Promise<OperationReceipt>
  timeline: () => Promise<string[]>
}

async function fixture(t: TestContext): Promise<Fixture> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-branch-pushes-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const repository = join(directory, 'repository')
  const remote = join(directory, 'remote.git')
  await git(directory, 'init', '-b', 'main', repository)
  await git(directory, 'init', '--bare', remote)
  await git(repository, ...identity, 'commit', '--allow-empty', '-m', 'base')
  await git(repository, 'remote', 'add', 'origin', remote)
  const app = join(directory, 'app')
  const persistence = new PersistenceService(app)
  const projects = new ProjectService(persistence)
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository
  })
  assert.ok(created.ok && created.project)
  const projectId = created.project.id
  const binding: GitHubBinding = {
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
  const store = new GitHubStore(app)
  await store.update((document) => ({ ...document, projects: { [projectId]: binding } }))
  const client = new GitHubClient(async (args) =>
    JSON.stringify(
      args[5] === '/user'
        ? { id: 1, login: 'octocat', avatar_url: 'https://avatars.githubusercontent.com/u/1' }
        : { id: 5, name: 'repo', owner: { login: 'octocat' }, default_branch: 'main' }
    )
  )
  const github = new LocalGitHub(remote)
  let refusal: GitHubError | null = null
  const start = (): Cubit => {
    const receipts = new OperationReceipts(app)
    const shown: GitHubPush[][] = []
    const connection = new GitHubConnection(store, client, projects)
    const pushes = new BranchPushes(store, client, connection, projects, persistence, receipts, {
      workspace: github,
      validate: async () => {
        if (refusal) throw refusal
      },
      changed: (list) => shown.push(list),
      activeWorkChanged: () => {},
      ended: () => {}
    })
    return { pushes, receipts, shown }
  }
  const addItem = async (name: string): Promise<Item> => {
    const result = await projects.request({
      action: 'createWorkItem',
      projectId,
      name,
      description: '',
      assistanceMode: true
    })
    assert.ok(result.ok)
    const { id: workItemId } = (await readWorkItems(projects)).find((item) => item.name === name)!
    const cwd = await projects.workspaces.prepare(workItemId)
    const { workspace } = (await readWorkItems(projects)).find((item) => item.name === name)!
    return {
      projectId,
      workItemId,
      cwd,
      branch: workspace!.branch,
      base: workspace!.baseCommit
    }
  }
  const cubit = start()
  const item = await addItem('Feature')
  return {
    ...cubit,
    github,
    remote,
    item,
    addItem,
    commit: async ({ cwd }, name) => {
      await writeFile(join(cwd, `${name}.txt`), name)
      await git(cwd, 'add', '.')
      await git(cwd, ...identity, 'commit', '-m', name)
      return git(cwd, 'rev-parse', 'HEAD')
    },
    push: ({ projectId, workItemId, branch }, headCommit, createsBranch = false) =>
      cubit.pushes.push({
        projectId,
        workItemId,
        approval: { headCommit, branch, binding },
        createsBranch
      }),
    restart: start,
    refuse: (reason, kind) => {
      refusal = reason ? new GitHubError(reason, kind) : null
    },
    reconnect: async (repositoryId) => {
      await store.update((document) => ({
        ...document,
        projects: { [projectId]: { ...binding, repositoryId } }
      }))
    },
    receipt: async ({ pushes } = cubit) => {
      const [push] = await pushes.snapshot()
      assert.ok(push?.receipt)
      return push.receipt
    },
    timeline: async () =>
      (await readWorkItems(projects)).flatMap(({ timeline }) =>
        timeline.flatMap((entry) =>
          entry.type === 'changes_pushed_to_github' ? [entry.payload.commit] : []
        )
      )
  }
}

test('a push whose answer was lost is unknown until a check finds it, and is never sent twice', async (t) => {
  const f = await fixture(t)
  await f.commit(f.item, 'one')
  const commit = await f.commit(f.item, 'two')
  f.github.losesAnswer = true
  await f.push(f.item, commit)
  const lost = await f.receipt()
  assert.equal(lost.state, 'unknown')
  assert.deepEqual(await f.timeline(), [])

  assert.equal((await f.receipts.check(lost.id)).state, 'unknown')
  await f.push(f.item, commit)
  assert.equal((await f.receipt()).state, 'unknown')

  f.github.offline = false
  const found = await f.receipts.check(lost.id)
  assert.equal(found.state, 'confirmed')
  assert.equal(found.destination, 'octocat/repo')
  assert.equal(found.push?.commits, 2)
  assert.deepEqual(await f.timeline(), [commit])
  assert.equal((await f.receipts.list()).length, 1)
  assert.deepEqual(f.github.pushed, [commit])
})

test('a commit that GitHub received is found although someone added another one to it', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  f.github.losesAnswer = true
  await f.push(f.item, commit)
  const colleague = join(f.remote, '..', 'colleague')
  await git(f.item.cwd, 'clone', '-b', f.item.branch, f.remote, colleague)
  await git(colleague, ...identity, 'commit', '--allow-empty', '-m', 'their commit')
  await git(colleague, 'push', 'origin', 'HEAD')
  f.github.offline = false
  assert.equal((await f.receipts.check((await f.receipt()).id)).state, 'confirmed')
})

test('a failed commit that another read finds below newer ones is confirmed', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  const hooks = await git(f.item.cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'hooks')
  await writeFile(join(hooks, 'pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  await f.push(f.item, commit)
  await rm(join(hooks, 'pre-push'))
  const newer = await f.commit(f.item, 'two')
  await git(f.item.cwd, 'push', 'origin', 'HEAD')

  await f.pushes.observed(f.item.workItemId, f.item.branch, async (saved) => {
    const { hasCommit } = await f.github.remoteBranch(f.item.cwd, f.remote, f.item.branch, saved)
    return hasCommit
  })
  assert.equal((await f.receipt()).state, 'confirmed')
  assert.deepEqual(await f.timeline(), [commit])
  assert.notEqual(newer, commit)
})

test('a failed push keeps its reason after a restart, and trying again pushes once', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  const hooks = await git(f.item.cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'hooks')
  await writeFile(join(hooks, 'pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  await f.push(f.item, commit)

  const restarted = f.restart()
  const failed = await f.receipt(restarted)
  assert.equal(failed.state, 'failed')
  assert.match(failed.error!, /Push did not complete/)

  await rm(join(hooks, 'pre-push'))
  f.github.pushed = []
  await restarted.pushes.retry(f.item)
  assert.equal((await f.receipt(restarted)).id, failed.id)
  assert.equal((await f.receipt(restarted)).state, 'confirmed')
  assert.deepEqual(f.github.pushed, [commit])
  assert.deepEqual(await f.timeline(), [commit])
})

test('trying again finds a commit that GitHub already has and pushes nothing', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  f.github.offline = true
  await f.push(f.item, commit)
  assert.equal((await f.receipt()).state, 'failed')
  assert.deepEqual(f.github.pushed, [])

  await git(f.item.cwd, 'push', 'origin', `HEAD:refs/heads/${f.item.branch}`)
  f.github.offline = false
  await f.pushes.retry(f.item)
  assert.equal((await f.receipt()).state, 'confirmed')
  assert.deepEqual(f.github.pushed, [])
})

test('Cubit that closed during a push does not know its result', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  const leaving = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<void>()
  f.github.beforePush = () => {
    leaving.resolve()
    return answer.promise
  }
  const push = f.push(f.item, commit)
  await leaving.promise
  const restarted = f.restart()
  assert.equal((await f.receipt(restarted)).state, 'unknown')
  answer.resolve()
  await push
})

test('a second click or window joins the running push and sees its result', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  const results = await Promise.all([f.push(f.item, commit), f.push(f.item, commit)])
  assert.equal(results[0], results[1])
  assert.deepEqual(f.github.pushed, [commit])
  await waitFor(() => f.shown.at(-1)?.[0].step === null)
  const steps = f.shown.map(([push]) => push?.step ?? null)
  assert.deepEqual(
    steps.filter((step, index) => step !== steps[index - 1]),
    ['checking', 'pushing', 'confirming', null]
  )
  assert.equal(f.shown.at(-1)![0].receipt?.state, 'confirmed')
})

test('two windows that try again together push once', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  f.github.offline = true
  await f.push(f.item, commit)
  f.github.offline = false
  await Promise.all([f.pushes.retry(f.item), f.pushes.retry(f.item)])
  assert.deepEqual(f.github.pushed, [commit])
})

test('only the newest version waits for a running push, and other Work Items do not wait', async (t) => {
  const f = await fixture(t)
  const other = await f.addItem('Other')
  const [first, second, third] = [
    await f.commit(f.item, 'one'),
    await f.commit(f.item, 'two'),
    await f.commit(f.item, 'three')
  ]
  const otherCommit = await f.commit(other, 'one')
  const leaving = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<void>()
  f.github.beforePush = () => {
    leaving.resolve()
    return answer.promise
  }
  const running = f.push(f.item, first)
  await leaving.promise
  f.github.beforePush = async () => {}
  const waiting = [f.push(f.item, second), f.push(f.item, third)]
  await f.push(other, otherCommit)
  assert.deepEqual(f.github.pushed, [first, otherCommit])
  answer.resolve()
  await Promise.all([running, ...waiting])
  assert.deepEqual(f.github.pushed, [first, otherCommit, third])
  assert.equal(await git(f.remote, 'rev-parse', `refs/heads/${f.item.branch}`), third)
})

test('a successful push includes earlier commits and clears their failure', async (t) => {
  const f = await fixture(t)
  f.github.offline = true
  await f.push(f.item, await f.commit(f.item, 'one'))
  f.github.offline = false
  const commit = await f.commit(f.item, 'two')
  await f.push(f.item, commit)
  const [only, ...others] = await f.receipts.list()
  assert.deepEqual(others, [])
  assert.deepEqual([only.state, only.push?.commit, only.push?.commits], ['confirmed', commit, 2])
})

test('pushing the same commit again adds nothing', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  await f.push(f.item, commit)
  const receipt = await f.receipt()
  await f.push(f.item, commit)
  assert.deepEqual(await f.receipts.list(), [receipt])
  assert.deepEqual(f.github.pushed, [commit])
  assert.deepEqual(await f.timeline(), [commit])
})

test('a push that was refused before it started is answered and not kept', async (t) => {
  const f = await fixture(t)
  f.refuse('Publication details changed.')
  await assert.rejects(f.push(f.item, await f.commit(f.item, 'one')), /details changed/)
  assert.deepEqual(await f.receipts.list(), [])
  assert.deepEqual(f.github.pushed, [])
})

test('a push that could not be checked because of the account keeps its reason', async (t) => {
  const f = await fixture(t)
  f.refuse('Sign in to GitHub CLI.', 'signed-out')
  await f.push(f.item, await f.commit(f.item, 'one'))
  const receipt = await f.receipt(f.restart())
  assert.deepEqual([receipt.state, receipt.error], ['failed', 'Sign in to GitHub CLI.'])
})

test('trying again looks at GitHub before the approval', async (t) => {
  const f = await fixture(t)
  f.github.offline = true
  await f.push(f.item, await f.commit(f.item, 'one'))
  f.github.offline = false
  await git(f.item.cwd, 'push', 'origin', `HEAD:refs/heads/${f.item.branch}`)
  f.refuse('Publication details changed.')
  await f.pushes.retry(f.item)
  assert.equal((await f.receipt()).state, 'confirmed')
})

test('a push to a repository that is no longer connected blocks nothing', async (t) => {
  const f = await fixture(t)
  f.github.losesAnswer = true
  await f.push(f.item, await f.commit(f.item, 'one'))
  await f.reconnect(6)
  assert.deepEqual(await f.pushes.snapshot(), [])
  await f.reconnect(5)
  assert.equal((await f.receipt()).state, 'unknown')
})

test('pushing a commit again does not report success when GitHub cannot be read', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  await f.push(f.item, commit)
  f.github.offline = true
  await assert.rejects(f.push(f.item, commit), /Could not verify/)
  assert.equal((await f.receipt()).state, 'confirmed')
})

test('a commit whose branch was deleted on GitHub is pushed again', async (t) => {
  const f = await fixture(t)
  const commit = await f.commit(f.item, 'one')
  await f.push(f.item, commit)
  await git(f.remote, 'update-ref', '-d', `refs/heads/${f.item.branch}`)
  await f.push(f.item, commit)
  assert.deepEqual(f.github.pushed, [commit, commit])
  assert.deepEqual(await f.timeline(), [commit])
})

test('automatic publication does not claim a branch that already existed', async (t) => {
  const f = await fixture(t)
  await git(f.item.cwd, 'push', 'origin', `HEAD:refs/heads/${f.item.branch}`)
  assert.equal(await f.push(f.item, f.item.base, true), null)
  assert.deepEqual(await f.receipts.list(), [])
  assert.deepEqual(await f.timeline(), [])
})

test('a retry from the list of operations answers when the branch exists by now', async (t) => {
  const f = await fixture(t)
  f.github.offline = true
  await f.push(f.item, f.item.base, true)
  f.github.offline = false
  const unrelated = await git(
    f.item.cwd,
    ...identity,
    'commit-tree',
    'HEAD^{tree}',
    '-m',
    'unrelated'
  )
  await git(f.item.cwd, 'push', 'origin', `${unrelated}:refs/heads/${f.item.branch}`)
  const result = await f.receipts.retry((await f.receipt()).id)
  assert.equal(result.state, 'failed')
  assert.match(result.error!, /already exists/)
})

test('trying again checks the approval again and keeps the push when it is refused', async (t) => {
  const f = await fixture(t)
  f.github.offline = true
  await f.push(f.item, await f.commit(f.item, 'one'))
  f.github.offline = false
  f.refuse('Accept the implementation first.')
  await f.pushes.retry(f.item)
  const receipt = await f.receipt()
  assert.deepEqual([receipt.state, receipt.error], ['failed', 'Accept the implementation first.'])
  assert.deepEqual(f.github.pushed, [])
})

test('a rejected push keeps the commits that are on GitHub', async (t) => {
  const f = await fixture(t)
  const theirs = await f.commit(f.item, 'theirs')
  await git(f.item.cwd, 'push', 'origin', `HEAD:refs/heads/${f.item.branch}`)
  await git(f.item.cwd, 'reset', '--hard', f.item.base)
  await f.push(f.item, await f.commit(f.item, 'ours'))
  assert.equal((await f.receipt()).state, 'failed')
  assert.equal(await git(f.remote, 'rev-parse', `refs/heads/${f.item.branch}`), theirs)
})
