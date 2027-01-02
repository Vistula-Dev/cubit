import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  conversationRecordSchema,
  type ConversationRecord
} from '../../../src/shared/conversations.ts'
import type { Worktree } from '../../../src/shared/worktrees.ts'
import { temporaryWorktreePrefix } from '../../../src/main/conversations/turnBranch.ts'
import { git } from '../../../src/main/repository/git.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import type { TerminalFolderUse } from '../../../src/main/terminal/TerminalService.ts'
import { WorktreeInventory } from '../../../src/main/workItems/WorktreeInventory.ts'
import { readWorkItems } from '../../support/readWorkItems.ts'
import { temporaryRepository, type TemporaryRepository } from '../../support/temporaryRepository.ts'

interface Fixture {
  directory: string
  repository: TemporaryRepository
  persistence: PersistenceService
  projects: ProjectService
  projectId: string
  inventory: WorktreeInventory
  /** What the faked terminals and Conversations report. */
  use: { terminal: TerminalFolderUse; busyProjects: Set<string>; busyWorkItems: Set<string> }
  workspace: (name: string) => Promise<{ workItemId: string; path: string }>
}

async function fixture(t: TestContext): Promise<Fixture> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-inventory-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }))
  const repository = await temporaryRepository(t)
  await repository.write('tracked.txt', 'base')
  await repository.commit('base')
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
  const projectId = created.project!.id
  const use: Fixture['use'] = {
    terminal: { open: false, lastOpenedAt: null },
    busyProjects: new Set(),
    busyWorkItems: new Set()
  }
  const inventory = new WorktreeInventory(
    persistence,
    { usageInside: () => use.terminal },
    {
      hasActiveTurn: (id) => use.busyProjects.has(id!),
      hasActiveWorkItemTurn: (id) => use.busyWorkItems.has(id)
    }
  )
  const workspace = async (name: string): Promise<{ workItemId: string; path: string }> => {
    const reply = await projects.request({
      action: 'createWorkItem',
      projectId,
      name,
      description: '',
      assistanceMode: true
    })
    assert.ok(reply.ok)
    const workItemId = (await readWorkItems(projects)).find((item) => item.name === name)!.id
    return { workItemId, path: await projects.workspaces.prepare(workItemId) }
  }
  return { directory, repository, persistence, projects, projectId, inventory, use, workspace }
}

function conversation(projectId: string, workItemId: string, at: string): ConversationRecord {
  return conversationRecordSchema.parse({
    id: randomUUID(),
    projectId,
    workItemId,
    title: 'Work',
    titleIsCustom: false,
    turns: [
      {
        id: randomUUID(),
        messages: [],
        status: 'completed',
        error: null,
        createdAt: at,
        updatedAt: at
      }
    ],
    selectedTurnId: null,
    status: 'completed',
    error: null,
    createdAt: at,
    updatedAt: at,
    provider: { threadId: null, turnId: null }
  })
}

test('lists each Work Item worktree with what protects it, and nothing else', async (t) => {
  const { repository, projectId, inventory, use, workspace } = await fixture(t)
  const { workItemId, path } = await workspace('Ticket')
  const byHand = await mkdtemp(join(tmpdir(), 'by-hand-'))
  t.after(() => rm(byHand, { recursive: true, force: true }))
  await repository.git('worktree', 'add', '--detach', join(byHand, 'copy'))

  const [clean, ...others] = await inventory.list()
  assert.deepEqual(others, [])
  assert.deepEqual(clean, {
    path,
    projectId,
    workItemId,
    branch: 'cubit/ticket',
    state: 'ready',
    sizeBytes: null,
    lastUsedAt: null,
    protections: []
  })

  await rm(join(path, 'tracked.txt'))
  assert.deepEqual((await inventory.list())[0].protections, ['uncommittedFiles'])

  use.terminal = { open: true, lastOpenedAt: null }
  use.busyWorkItems.add(workItemId)
  assert.deepEqual((await inventory.one(path))?.protections, [
    'uncommittedFiles',
    'openTerminal',
    'workingAgent'
  ])
})

/** Every file and folder below a folder, which listing must leave as they are. */
async function contents(folder: string): Promise<string[]> {
  return (await readdir(folder, { recursive: true })).sort()
}

test('shows deleted and leftover folders, and changes nothing', async (t) => {
  const { persistence, repository, projectId, inventory, workspace } = await fixture(t)
  const deleted = await workspace('Deleted')
  await rm(deleted.path, { recursive: true, force: true })
  const orphanId = randomUUID()
  const orphan = persistence.workspaceDirectory(orphanId, 'left-over')
  await mkdir(orphan, { recursive: true })
  const removed = await workspace('Removed')
  const dropped = await persistence.update((state) => ({
    ok: true,
    value: { ...state, workItems: state.workItems.filter(({ id }) => id !== removed.workItemId) }
  }))
  assert.ok(dropped.ok)

  const before = await repository.git('worktree', 'list', '--porcelain')
  const folders = await contents(persistence.workspaceRoot)
  const listed = await inventory.list()
  assert.equal(await repository.git('worktree', 'list', '--porcelain'), before)
  assert.deepEqual(await contents(persistence.workspaceRoot), folders)

  assert.equal(listed.length, 3)
  const byBranch = (branch: string | null): Worktree =>
    listed.find((worktree) => worktree.branch === branch)!
  assert.deepEqual(
    [byBranch('cubit/deleted').state, byBranch('cubit/deleted').workItemId],
    ['missing', deleted.workItemId]
  )
  // Its Work Item is gone, but Git still says which Project it belongs to.
  assert.deepEqual(
    [byBranch('cubit/removed').state, byBranch('cubit/removed').workItemId],
    ['unrecorded', null]
  )
  assert.equal(byBranch('cubit/removed').projectId, projectId)
  assert.deepEqual(byBranch(null), {
    path: await realpath(orphan),
    projectId: null,
    workItemId: null,
    branch: null,
    state: 'unrecorded',
    sizeBytes: null,
    lastUsedAt: null,
    protections: ['unknown']
  })
})

test('protects what it cannot read and still lists the rest', async (t) => {
  const { projects, inventory, workspace } = await fixture(t)
  const healthy = await workspace('Healthy')
  const broken = await temporaryRepository(t)
  await broken.commit('base')
  const other = await projects.request({
    action: 'create',
    name: 'Broken',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: broken.cwd
  })
  assert.ok(other.ok)
  const item = await projects.request({
    action: 'createWorkItem',
    projectId: other.project!.id,
    name: 'Stranded',
    description: '',
    assistanceMode: true
  })
  assert.ok(item.ok)
  const stranded = (await readWorkItems(projects)).find(({ name }) => name === 'Stranded')!
  const path = await projects.workspaces.prepare(stranded.id)
  await rm(join(broken.cwd, '.git'), { recursive: true, force: true })

  const listed = await inventory.list()
  assert.equal(listed.length, 2)
  const found = (id: string): Worktree => listed.find(({ workItemId }) => workItemId === id)!
  assert.deepEqual(found(healthy.workItemId).protections, [])
  assert.deepEqual(found(stranded.id).protections, ['unknown'])
  assert.equal(found(stranded.id).state, 'unavailable')
  assert.equal(found(stranded.id).path, path)
})

test('lists the temporary worktree of a Turn and protects it while its Project is busy', async (t) => {
  const { repository, projectId, inventory, use } = await fixture(t)
  const path = await mkdtemp(join(tmpdir(), temporaryWorktreePrefix))
  t.after(() => rm(path, { recursive: true, force: true }))
  await rm(path, { recursive: true })
  await repository.git('worktree', 'add', '--detach', path)

  const [idle] = await inventory.list()
  assert.deepEqual(
    [idle.path, idle.projectId, idle.state, idle.branch, idle.protections],
    [await realpath(path), projectId, 'unrecorded', null, []]
  )
  use.busyProjects.add(projectId)
  assert.deepEqual((await inventory.one(path))?.protections, ['workingAgent'])
})

test('takes the last use from the latest Turn, commit and terminal', async (t) => {
  const { persistence, projectId, inventory, use, workspace } = await fixture(t)
  const { workItemId, path } = await workspace('Ticket')
  const env = { ...process.env, GIT_COMMITTER_DATE: '2030-02-01T00:00:00Z' }
  await git(path, ['commit', '--allow-empty', '-m', 'work'], { env })
  assert.equal((await inventory.one(path))?.lastUsedAt, '2030-02-01T00:00:00.000Z')

  use.terminal = { open: false, lastOpenedAt: '2030-03-01T00:00:00.000Z' }
  assert.equal((await inventory.one(path))?.lastUsedAt, '2030-03-01T00:00:00.000Z')

  const saved = await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      conversations: [conversation(projectId, workItemId, '2030-04-01T00:00:00.000Z')]
    }
  }))
  assert.ok(saved.ok)
  assert.equal((await inventory.one(path))?.lastUsedAt, '2030-04-01T00:00:00.000Z')
})

test('measures only listed worktrees, without following links', async (t) => {
  const { inventory, repository, workspace } = await fixture(t)
  const { path } = await workspace('Ticket')
  const before = (await inventory.size(path))!
  await mkdir(join(path, 'nested'))
  await writeFile(join(path, 'nested', 'file'), 'x'.repeat(1000))
  assert.equal(await inventory.size(path), before + 1000)

  await writeFile(join(repository.cwd, 'large'), 'x'.repeat(100_000))
  await symlink(repository.cwd, join(path, 'link'), 'junction')
  assert.ok((await inventory.size(path))! < before + 2000)
  assert.equal(await inventory.size(repository.cwd), null)

  const reply = await inventory.request({ action: 'size', path })
  assert.ok(reply.ok && reply.sizeBytes !== null)
  assert.equal((await inventory.request({ action: 'remove', path })).ok, false)
})

test('protects a temporary worktree while any Project of its repository is busy', async (t) => {
  const { repository, projects, inventory, use } = await fixture(t)
  const second = await projects.request({
    action: 'create',
    name: 'Second',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository.cwd
  })
  assert.ok(second.ok)
  const path = await mkdtemp(join(tmpdir(), temporaryWorktreePrefix))
  t.after(() => rm(path, { recursive: true, force: true }))
  await rm(path, { recursive: true })
  await repository.git('worktree', 'add', '--detach', path)

  use.busyProjects.add(second.project!.id)
  assert.deepEqual((await inventory.one(path))?.protections, ['workingAgent'])
})

test('counts an unsaved file inside a submodule', async (t) => {
  const { repository, inventory, workspace } = await fixture(t)
  const library = await temporaryRepository(t)
  await library.write('library.txt', 'library')
  await library.commit('library')
  const allowFiles = ['-c', 'protocol.file.allow=always']
  await repository.git(...allowFiles, 'submodule', 'add', library.cwd, 'library')
  await repository.commit('add library')
  const { path } = await workspace('Ticket')
  await git(path, [...allowFiles, 'submodule', 'update', '--init'])
  assert.deepEqual((await inventory.one(path))?.protections, [])

  await writeFile(join(path, 'library', 'unsaved.txt'), 'work')
  assert.deepEqual((await inventory.one(path))?.protections, ['uncommittedFiles'])
})
