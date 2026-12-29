import { readWorkItems } from '../../support/readWorkItems.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { Project } from '../../../src/shared/projects.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import { createWorkspaceBranch } from '../../../src/main/workItems/branchName.ts'
import { headCommit } from '../../../src/main/repository/git.ts'
import { WorkspaceToolsService } from '../../../src/main/repository/WorkspaceToolsService.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository, type TemporaryRepository } from '../../support/temporaryRepository.ts'

const execute = promisify(execFile)

test('Implementation creates one Work Item Workspace from a clean canonical HEAD', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-workspace-'))
  const repository = join(directory, 'repository')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const git = (args: string[]): Promise<{ stdout: string }> =>
    execute('git', args, { cwd: repository, windowsHide: true })

  try {
    await execute('git', ['init', repository])
    await writeFile(join(repository, 'tracked.txt'), 'base')
    await git(['add', 'tracked.txt'])
    await git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'])
    const baseCommit = (await git(['rev-parse', 'HEAD'])).stdout.trim()

    const project = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    assert.equal(project.ok, true)
    if (!project.ok) return
    const created = await projects.request({
      action: 'createWorkItem',
      projectId: project.project!.id,
      name: 'Work Item',
      description: '',
      assistanceMode: true
    })
    assert.equal(created.ok, true)
    if (!created.ok) return
    const workItemId = (await readWorkItems(projects))[0].id

    assert.deepEqual(await projects.supportingDirectory(project.project!.id, null), {
      path: repository
    })
    assert.deepEqual(await projects.supportingDirectory(project.project!.id, workItemId), {
      path: repository
    })
    await assert.rejects(
      projects.supportingDirectory(crypto.randomUUID(), workItemId),
      /not found in this Project/
    )
    const originalBranch = (await git(['symbolic-ref', '--short', 'HEAD'])).stdout.trim()

    await writeFile(join(repository, 'tracked.txt'), 'dirty')
    await writeFile(join(repository, 'untracked.txt'), 'dirty')
    await assert.rejects(projects.workspaces.prepare(workItemId), /uncommitted changes/)
    const unchanged = await projects.request({ action: 'state' })
    assert.ok(unchanged.ok)
    assert.equal(unchanged.workItems[0].workspace, null)

    await git(['restore', 'tracked.txt'])
    await rm(join(repository, 'untracked.txt'))
    const workspace = await projects.workspaces.prepare(workItemId)
    assert.equal(workspace, persistence.workspaceDirectory(workItemId, 'work-item'))
    assert.equal(
      (await execute('git', ['rev-parse', 'HEAD'], { cwd: workspace })).stdout.trim(),
      baseCommit
    )
    assert.equal(await readFile(join(workspace, 'tracked.txt'), 'utf8'), 'base')

    const state = await projects.request({ action: 'state' })
    assert.equal(state.ok, true)
    if (!state.ok) return
    assert.deepEqual(state.workItems[0].workspace, {
      baseCommit,
      sourceBranch: originalBranch,
      branch: 'cubit/work-item'
    })
    assert.deepEqual(state.workItems[0].timeline.at(-1), {
      id: state.workItems[0].timeline.at(-1)!.id,
      timestamp: state.workItems[0].timeline.at(-1)!.timestamp,
      type: 'git_worktree_created',
      description: 'Git Worktree created.',
      payload: {
        repositoryPath: workspace,
        branch: 'cubit/work-item',
        baseCommit
      }
    })

    assert.deepEqual(await projects.supportingDirectory(project.project!.id, workItemId), {
      path: workspace,
      baseCommit
    })
    assert.equal((await git(['symbolic-ref', '--short', 'HEAD'])).stdout.trim(), originalBranch)
    await writeFile(join(workspace, 'tracked.txt'), 'implementation')
    assert.equal(await projects.workspaces.prepare(workItemId), workspace)
    assert.equal((await git(['status', '--short'])).stdout, '')
    const duplicate = await projects.request({
      action: 'createWorkItem',
      projectId: project.project!.id,
      name: 'Work Item',
      description: '',
      assistanceMode: true
    })
    assert.equal(duplicate.ok, true)
    if (!duplicate.ok) return
    const secondId = (await readWorkItems(projects)).find(({ id }) => id !== workItemId)!.id
    const secondWorkspace = await projects.workspaces.prepare(secondId)
    assert.equal(
      (await execute('git', ['branch', '--show-current'], { cwd: secondWorkspace })).stdout.trim(),
      'cubit/work-item-2'
    )
    assert.equal(secondWorkspace, persistence.workspaceDirectory(secondId, 'work-item-2'))

    // Only a branch that contains the recorded base may stand in for the recorded one.
    const inSecond = (...args: string[]): Promise<unknown> =>
      execute('git', args, { cwd: secondWorkspace, windowsHide: true })
    await inSecond('checkout', '-b', 'continued')
    assert.equal(await projects.workspaces.directory(secondId), secondWorkspace)
    await inSecond('checkout', '--orphan', 'unrelated')
    await inSecond(
      ...['-c', 'user.name=Test', '-c', 'user.email=test@example.com'],
      ...['commit', '-m', 'unrelated']
    )
    await assert.rejects(
      projects.workspaces.directory(secondId),
      /no longer matches its recorded branch and base/
    )
    await rm(secondWorkspace, { recursive: true, force: true, maxRetries: 3 })
    await assert.rejects(projects.workspaces.directory(secondId), /Workspace is unavailable/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('browsing a Workspace verifies it once until its record changes or some time passes', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.write('example.txt', 'before\n')
  await repository.commit('base')
  const directory = await mkdtemp(join(tmpdir(), 'cubit-browse-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }))
  const persistence = new PersistenceService(directory)
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository.cwd
  })
  assert.ok(project.ok)
  const projectId = project.project!.id
  const created = await projects.request({
    action: 'createWorkItem',
    projectId,
    name: 'Work Item',
    description: '',
    assistanceMode: true
  })
  assert.ok(created.ok)
  const workItemId = (await readWorkItems(projects))[0].id
  const tools = new WorkspaceToolsService((...ids) => projects.supportingDirectory(...ids))
  const context = { projectId, workItemId }
  const browse = (): Promise<string[]> =>
    gitCommands(async () => {
      const text = await tools.request({ ...context, action: 'read', path: 'example.txt' })
      assert.ok(text.ok)
      assert.ok((await tools.request({ ...context, action: 'files', path: '' })).ok)
      assert.ok((await tools.request({ ...context, action: 'diff', scope: 'unstaged' })).ok)
    })
  const onlyDiff = ['-c core.quotePath=false diff --no-ext-diff --no-textconv --']

  assert.equal((await browse()).length, 2)
  assert.deepEqual(await browse(), onlyDiff)

  // The new Workspace takes the place of the Project repository at once.
  const workspace = await projects.workspaces.prepare(workItemId)
  assert.equal((await projects.supportingDirectory(projectId, workItemId)).path, workspace)
  assert.deepEqual(await browse(), onlyDiff)

  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        workspace: { ...item.workspace!, approvedBranches: ['other'] }
      }))
    }
  }))
  assert.ok((await browse()).length > 1)
  assert.deepEqual(await browse(), onlyDiff)

  // Agents never rely on an earlier check, and a changed checkout is noticed after a while.
  await repository.git('-C', workspace, 'checkout', '--orphan', 'unrelated')
  await repository.git('-C', workspace, 'commit', '-m', 'unrelated')
  await assert.rejects(projects.workspaces.directory(workItemId), /no longer matches/)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  t.mock.timers.tick(10_000)
  await assert.rejects(projects.supportingDirectory(projectId, workItemId), /no longer matches/)
})

interface UpstreamFixture {
  projects: ProjectService
  local: TemporaryRepository
  remote: TemporaryRepository
  /** Creates a Work Item and returns its ID. */
  workItem: (name: string) => Promise<string>
  /** Asserts that no Workspace is created, and that the checkout stays at the same commit. */
  assertRefused: (workItemId: string, reason: RegExp) => Promise<void>
}

/** A Project repository whose `main` tracks the `main` of a real remote repository. */
async function upstreamFixture(t: TestContext): Promise<UpstreamFixture> {
  const remote = await temporaryRepository(t)
  await remote.write('tracked.txt', 'base')
  await remote.commit('base')
  const local = await temporaryRepository(t)
  await local.git('remote', 'add', 'origin', remote.cwd)
  await local.git('fetch', 'origin')
  await local.git('checkout', '-B', 'main', '--track', 'origin/main')
  const directory = await mkdtemp(join(tmpdir(), 'cubit-upstream-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }))
  const projects = new ProjectService(new PersistenceService(directory))
  const project = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: local.cwd
  })
  assert.ok(project.ok)
  const projectId = project.project!.id
  return {
    projects,
    local,
    remote,
    workItem: async (name) => {
      const created = await projects.request({
        action: 'createWorkItem',
        projectId,
        name,
        description: '',
        assistanceMode: true
      })
      assert.ok(created.ok)
      return (await readWorkItems(projects)).find((item) => item.name === name)!.id
    },
    assertRefused: async (workItemId, reason) => {
      const head = await headCommit(local.cwd)
      await assert.rejects(projects.workspaces.prepare(workItemId), reason)
      assert.equal(await headCommit(local.cwd), head)
      assert.equal(await local.git('branch', '--list', 'cubit/*'), '')
      assert.equal((await local.git('worktree', 'list')).trim().split('\n').length, 1)
      const item = (await readWorkItems(projects)).find(({ id }) => id === workItemId)!
      assert.equal(item.workspace, null)
    }
  }
}

test('new Workspaces start from the latest upstream commit and existing ones stay', async (t) => {
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  const first = await workItem('First')
  const second = await workItem('Second')
  const third = await workItem('Third')
  const latest = await remote.commit('latest')
  // Work Items that start together do not compete for the repository.
  const workspaces = await Promise.all([first, second].map((id) => projects.workspaces.prepare(id)))
  for (const workspace of workspaces) assert.equal(await headCommit(workspace), latest)
  assert.equal(await headCommit(local.cwd), latest)
  const items = await readWorkItems(projects)
  assert.equal(items.find(({ id }) => id === first)!.workspace!.baseCommit, latest)

  const newer = await remote.commit('newer')
  assert.equal(await headCommit(await projects.workspaces.prepare(first)), latest)
  assert.equal(await headCommit(local.cwd), latest)
  assert.equal(await headCommit(await projects.workspaces.prepare(third)), newer)
})

test('a Workspace starts from unpushed commits when the upstream has nothing new', async (t) => {
  const { projects, local, workItem } = await upstreamFixture(t)
  const unpushed = await local.commit('unpushed')
  const workspace = await projects.workspaces.prepare(await workItem('Ahead'))
  assert.equal(await headCommit(workspace), unpushed)
})

test('a Workspace starts from the local commit without an upstream', async (t) => {
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  const base = await headCommit(local.cwd)
  await remote.commit('latest')
  await local.git('checkout', '--no-track', '-b', 'local-only')
  assert.equal(await headCommit(await projects.workspaces.prepare(await workItem('Local'))), base)
  await local.git('checkout', '--detach')
  assert.equal(
    await headCommit(await projects.workspaces.prepare(await workItem('Detached'))),
    base
  )
})

test('no Workspace is created from a branch that diverged from its upstream', async (t) => {
  const { local, remote, workItem, assertRefused } = await upstreamFixture(t)
  await local.commit('unpushed')
  await remote.commit('latest')
  await assertRefused(await workItem('Diverged'), /have diverged/)
})

test('no Workspace is created when the upstream cannot be fetched', async (t) => {
  const { local, remote, workItem, assertRefused } = await upstreamFixture(t)
  const id = await workItem('Unreachable')
  await local.git('remote', 'set-url', 'origin', join(remote.cwd, 'missing'))
  await assertRefused(id, /Could not fetch/)
  await local.git('remote', 'set-url', 'origin', remote.cwd)
  await remote.git('branch', '-m', 'main', 'renamed')
  await assertRefused(id, /Could not fetch/)
})

test('uncommitted changes are refused before the upstream is fetched', async (t) => {
  const { local, remote, workItem, assertRefused } = await upstreamFixture(t)
  await remote.commit('latest')
  await local.write('tracked.txt', 'dirty')
  const fetched = await local.git('rev-parse', 'origin/main')
  await assertRefused(await workItem('Dirty'), /uncommitted changes/)
  assert.equal(await local.git('rev-parse', 'origin/main'), fetched)
  assert.equal(await readFile(join(local.cwd, 'tracked.txt'), 'utf8'), 'dirty')
})

test('a fast-forward never replaces ignored files', async (t) => {
  const { local, remote, workItem, assertRefused } = await upstreamFixture(t)
  await local.write('.git/info/exclude', 'secret.txt\n')
  await local.write('secret.txt', 'mine')
  await remote.write('secret.txt', 'theirs')
  await remote.commit('track the file')
  await assertRefused(await workItem('Ignored'), /Could not fast-forward/)
  assert.equal(await readFile(join(local.cwd, 'secret.txt'), 'utf8'), 'mine')
})

test('a feature branch that tracks another branch keeps its own commits as the base', async (t) => {
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  await local.git('checkout', '-b', 'feature', '--track', 'origin/main')
  const latest = await remote.commit('latest')
  assert.equal(await headCommit(await projects.workspaces.prepare(await workItem('New'))), latest)
  const own = await local.commit('own')
  await remote.commit('newer')
  assert.equal(await headCommit(await projects.workspaces.prepare(await workItem('Own'))), own)
})

test('a repository that changes during the fetch is not updated', async (t) => {
  const { local, remote, workItem, assertRefused } = await upstreamFixture(t)
  await local.git('branch', '--no-track', 'release')
  await remote.commit('latest')
  // Git runs this hook when the fetch updates its remote-tracking branch.
  const hook = join(local.cwd, '.git/hooks/reference-transaction')
  const during = async (command: string): Promise<void> =>
    writeFile(hook, `#!/bin/sh\n[ "$1" = committed ] || exit 0\nrm -f "$0"\n${command}\n`, {
      mode: 0o755
    })
  const id = await workItem('Changed')
  await during('git symbolic-ref HEAD refs/heads/release')
  await assertRefused(id, /changed while/)
  await local.git('checkout', 'main')
  await remote.commit('newer')
  await during('echo dirty > tracked.txt')
  await assertRefused(id, /changed while/)
})

test('an update that changes a checked-out submodule is left to the user', async (t) => {
  const allowed = process.env.GIT_ALLOW_PROTOCOL
  process.env.GIT_ALLOW_PROTOCOL = 'file'
  t.after(() => {
    if (allowed === undefined) delete process.env.GIT_ALLOW_PROTOCOL
    else process.env.GIT_ALLOW_PROTOCOL = allowed
  })
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  const library = await temporaryRepository(t)
  await library.commit('library')
  await remote.git('submodule', 'add', library.cwd, 'library')
  await remote.commit('add the submodule')
  await local.git('pull', '--ff-only')
  await local.git('submodule', 'update', '--init')
  // Other changes are still pulled in.
  const latest = await remote.commit('latest')
  assert.equal(await headCommit(await projects.workspaces.prepare(await workItem('New'))), latest)

  await library.commit('newer')
  await remote.git('-C', 'library', 'pull', '--ff-only')
  await remote.commit('update the submodule')
  await local.git('config', 'submodule.library.ignore', 'all')
  await assert.rejects(
    projects.workspaces.prepare(await workItem('Submodule')),
    /change a submodule/
  )
  assert.equal(await headCommit(local.cwd), latest)
  assert.equal(await local.git('status', '--porcelain', '--ignore-submodules=none'), '')
})

test('a fast-forward runs no hooks', async (t) => {
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  const latest = await remote.commit('latest')
  await writeFile(join(local.cwd, '.git/hooks/post-merge'), '#!/bin/sh\necho ran > hook.txt\n', {
    mode: 0o755
  })
  assert.equal(await headCommit(await projects.workspaces.prepare(await workItem('Hook'))), latest)
  assert.equal(await local.git('status', '--porcelain'), '')
})

test('a Work Item that is removed during the fetch leaves no branch or worktree', async (t) => {
  const { projects, local, remote, workItem } = await upstreamFixture(t)
  const latest = await remote.commit('latest')
  const id = await workItem('Removed')
  const preparing = assert.rejects(projects.workspaces.prepare(id), /was not found/)
  assert.ok((await projects.request({ action: 'deleteWorkItem', workItemId: id })).ok)
  await preparing
  assert.equal(await headCommit(local.cwd), latest)
  assert.equal(await local.git('branch', '--list', 'cubit/*'), '')
})

interface NamingFixture {
  persistence: PersistenceService
  projects: ProjectService
  project: Project
  addItem: (name: string) => Promise<string>
}

async function createNamingFixture(
  t: TestContext,
  prefix: string,
  files: Record<string, string> = {}
): Promise<NamingFixture> {
  const repository = await temporaryRepository(t)
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(repository.cwd, path)), { recursive: true })
    await repository.write(path, content)
  }
  await repository.commit('base')
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }))
  const persistence = new PersistenceService(directory)
  const projects = new ProjectService(persistence)
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository.cwd
  })
  assert.ok(created.ok)
  const project = created.project
  const addItem = async (name: string): Promise<string> => {
    assert.ok(
      (
        await projects.request({
          action: 'createWorkItem',
          projectId: project.id,
          name,
          description: '',
          assistanceMode: true
        })
      ).ok
    )
    return (await readWorkItems(projects)).find((item) => item.name === name)!.id
  }
  return { persistence, projects, project, addItem }
}

test('generated Workspace names respect instruction precedence and keep collision suffixes', async (t) => {
  const repositoryRule = 'Branch names must include the ticket number.'
  const customRule = 'Use feat/<id>-<slug> format.'
  const { persistence, projects, project, addItem } = await createNamingFixture(
    t,
    'cubit-naming-',
    {
      'CONTRIBUTING.md': repositoryRule,
      'docs/branching.md': customRule
    }
  )
  const generator = async ({ prompt }: { prompt: string }): Promise<string> => {
    assert.match(prompt, /Project override takes priority/)
    return JSON.stringify({
      branch: 'cubit/Improve-123-Names',
      digitRequirement: { quote: repositoryRule, file: 'CONTRIBUTING.md' }
    })
  }
  const first = await addItem('Improve branch name generation')
  await projects.workspaces.prepare(first, generator)
  const second = await addItem('Improve branch naming again')
  await projects.workspaces.prepare(second, generator)
  let items = await readWorkItems(projects)
  assert.equal(items.find(({ id }) => id === first)!.workspace!.branch, 'cubit/improve-123-names')
  assert.equal(
    items.find(({ id }) => id === second)!.workspace!.branch,
    'cubit/improve-123-names-2'
  )

  assert.ok(
    (
      await projects.request({
        action: 'edit',
        projectId: project.id,
        name: project.name,
        description: project.description,
        color: project.color,
        checks: project.checks,
        standardsFiles: ['docs/branching.md'],
        commitInstructions: project.commitInstructions,
        branchInstructions: ''
      })
    ).ok
  )
  const custom = await addItem('Custom standards file')
  await projects.workspaces.prepare(custom, async () =>
    JSON.stringify({
      branch: 'feat/77-custom-rule',
      digitRequirement: { quote: customRule, file: 'docs/branching.md' }
    })
  )
  items = await readWorkItems(projects)
  assert.equal(items.find(({ id }) => id === custom)!.workspace!.branch, 'feat/77-custom-rule')

  assert.ok(
    (
      await projects.request({
        action: 'edit',
        projectId: project.id,
        name: project.name,
        description: project.description,
        color: project.color,
        checks: project.checks,
        commitInstructions: project.commitInstructions,
        branchInstructions: 'Use short branch names.'
      })
    ).ok
  )
  const third = await addItem('Project override')
  await projects.workspaces.prepare(third, generator)
  items = await readWorkItems(projects)
  assert.equal(items.find(({ id }) => id === third)!.workspace!.branch, 'cubit/improve-names')
  const state = await persistence.load()
  assert.ok(state.ok)
  assert.deepEqual(state.value.conversations, [])
  assert.ok(state.value.workItems.every((item) => item.implementationRuns.length === 0))
})

test('failed and invalid naming responses use the deterministic title fallback', async (t) => {
  const { projects, addItem } = await createNamingFixture(t, 'cubit-naming-fallback-')
  for (const [title, generate, expected] of [
    [
      'Failed 123',
      async () => {
        throw new Error('unavailable')
      },
      'cubit/failed'
    ],
    ['Invalid 456', async () => 'not JSON', 'cubit/invalid']
  ] as const) {
    const id = await addItem(title)
    await projects.workspaces.prepare(id, generate)
    assert.equal(
      (await readWorkItems(projects)).find((item) => item.id === id)!.workspace!.branch,
      expected
    )
  }
})

test('Workspace creation shortens only whole words after a Git length error', async () => {
  const attempts: string[] = []
  const created = await createWorkspaceBranch(
    'cubit/alpha-beta-gamma',
    ['cubit/alpha-beta'],
    (branch) => branch,
    async (branch) => {
      attempts.push(branch)
      if (attempts.length === 1) throw new Error('ENAMETOOLONG: path too long')
    }
  )
  assert.deepEqual(attempts, ['cubit/alpha-beta-gamma', 'cubit/alpha-beta-2'])
  assert.equal(created.branch, 'cubit/alpha-beta-2')
  await assert.rejects(
    createWorkspaceBranch(
      'cubit/alpha-beta',
      [],
      (branch) => branch,
      async () => {
        throw new Error('permission denied')
      }
    ),
    /Could not create the Workspace/
  )
})
