import { trackWorkItemOperation } from '../../../src/main/workItems/workItemCommands.ts'
import { broadcastSavedState } from '../../../src/main/persistence/broadcastSavedState.ts'
import { readWorkItems } from '../../support/readWorkItems.ts'
import { test } from 'node:test'
import { getWorkItemLifecycle } from '../../../src/shared/workItems/workItemLifecycle.ts'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import {
  projectRequestSchema,
  type Project,
  type ProjectReply
} from '../../../src/shared/projects.ts'
import { conversationRequestSchema } from '../../../src/shared/conversations.ts'

const execute = promisify(execFile)

test('an edit is refused when its field changed since the draft started, and other fields combine', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-versions-'))
  try {
    const repository = join(directory, 'repository')
    await execute('git', ['init', repository])
    const projects = new ProjectService(new PersistenceService(directory))
    const created = await projects.request({
      action: 'create',
      name: 'Project',
      description: 'Start',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    assert.ok(created.ok)
    const projectId = created.project.id
    await projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Item',
      description: 'Start',
      assistanceMode: false
    })
    const [{ id: workItemId }] = await readWorkItems(projects)
    const readProject = async (): Promise<Project> => {
      const state = await projects.request({ action: 'state' })
      assert.ok(state.ok)
      return state.projects[0]
    }
    const records = [
      {
        target: { action: 'editWorkItem', workItemId } as const,
        read: async () => (await readWorkItems(projects))[0],
        name: 'Item'
      },
      {
        target: { action: 'edit', projectId } as const,
        read: readProject,
        name: 'Project'
      }
    ]
    for (const { target, read, name } of records) {
      const edit = (
        changes: { name?: string; description?: string },
        base: { name?: string; description?: string }
      ): Promise<ProjectReply> => projects.request({ ...target, ...changes, base })

      assert.ok((await edit({ description: 'Theirs' }, { description: 'Start' })).ok)
      const refused = await edit(
        { name: 'Mine', description: 'Mine' },
        { name, description: 'Start' }
      )
      assert.ok(!refused.ok)
      assert.deepEqual(refused.conflict, ['description'])
      const unchanged = await read()
      assert.equal(unchanged.name, name, 'a refused edit writes nothing')
      assert.equal(unchanged.description, 'Theirs')

      assert.ok((await edit({ name: 'Mine' }, { name })).ok)
      const combined = await read()
      assert.equal(combined.name, 'Mine')
      assert.equal(combined.description, 'Theirs')

      // The same value typed twice leaves nothing to compare.
      assert.ok((await edit({ description: 'Theirs' }, { description: 'Start' })).ok)
      const unnamed = await edit({ description: 'Mine' }, {})
      assert.ok(!unnamed.ok)
      assert.deepEqual(unnamed.conflict, ['description'])
    }

    const instructions = { commitInstructions: 'feat: <summary>' }
    const target = { action: 'edit', projectId } as const
    assert.ok(
      (await projects.request({ ...target, ...instructions, base: { commitInstructions: '' } })).ok
    )
    const check = { id: crypto.randomUUID(), name: 'Test', script: 'pnpm test' }
    const added = { ...target, checks: [check], base: { checks: [] } }
    assert.ok((await projects.request(added)).ok)
    const project = await readProject()
    assert.equal(project.commitInstructions, instructions.commitInstructions)
    assert.deepEqual(project.checks, [check])
    const stale = await projects.request({ ...target, checks: [], base: { checks: [] } })
    assert.ok(!stale.ok)
    assert.deepEqual(stale.conflict, ['checks'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('an edit of one section keeps what another window saved in the others', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-sections-'))
  try {
    const repository = join(directory, 'repository')
    await execute('git', ['init', repository])
    await writeFile(join(repository, 'STANDARDS.md'), 'Use tabs.')
    const projects = new ProjectService(new PersistenceService(directory))
    const created = await projects.request({
      action: 'create',
      name: 'Project',
      description: 'Start',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    assert.ok(created.ok)
    const original = created.project
    const target = { action: 'edit', projectId: original.id } as const
    const check = { id: crypto.randomUUID(), name: 'Test', script: 'pnpm test' }
    const { standardsFiles = [] } = original
    // Every base comes from the original Project, as in windows that opened it at the same time.
    const replies = await Promise.all([
      projects.request({ ...target, name: 'Renamed', base: { name: 'Project' } }),
      projects.request({ ...target, commitInstructions: 'feat', base: { commitInstructions: '' } }),
      projects.request({ ...target, branchInstructions: 'fix/', base: { branchInstructions: '' } }),
      projects.request({ ...target, standardsFiles: ['STANDARDS.md'], base: { standardsFiles } }),
      projects.request({ ...target, checks: [check], base: { checks: [] } }),
      projects.request({ ...target, standardsFiles: ['missing.md'], base: { standardsFiles } })
    ])
    assert.deepEqual(
      replies.map(({ ok }) => ok),
      [true, true, true, true, true, false]
    )
    const state = await projects.request({ action: 'state' })
    assert.ok(state.ok)
    assert.deepEqual(state.projects[0], {
      ...original,
      name: 'Renamed',
      commitInstructions: 'feat',
      branchInstructions: 'fix/',
      standardsFiles: ['STANDARDS.md'],
      checks: [check]
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('public Project commands reject unusable repositories and retain the canonical checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-projects-'))
  const validRepository = join(directory, 'valid')
  const nestedDirectory = join(validRepository, 'nested')
  const nonRepository = join(directory, 'not-a-repository')
  const invalidRepository = join(directory, 'invalid')
  const missingRepository = join(directory, 'missing')

  try {
    await mkdir(nestedDirectory, { recursive: true })
    await mkdir(nonRepository)
    await mkdir(join(invalidRepository, '.git'), { recursive: true })
    await writeFile(join(invalidRepository, '.git', 'HEAD'), 'not a valid HEAD')
    await execute('git', ['init', validRepository])

    const persistence = new PersistenceService(directory)
    const projects = new ProjectService(persistence)
    for (const [repositoryLocation, message] of [
      [missingRepository, 'does not exist'],
      [nonRepository, 'not a Git repository'],
      [invalidRepository, 'not a valid Git repository']
    ]) {
      const reply = await projects.request({
        action: 'create',
        name: 'Project',
        description: '',
        color: 'var(--color-project-1)',
        repositoryLocation
      })
      assert.equal(reply.ok, false)
      if (!reply.ok) assert.match(reply.error, new RegExp(message, 'i'))
    }

    const reply = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: nestedDirectory
    })
    assert.equal(reply.ok, true)
    if (!reply.ok) return
    assert.equal(reply.project.repositoryLocation, await realpath(validRepository))
    assert.equal(
      await projects.executionDirectory(reply.project.id),
      await realpath(validRepository)
    )
    const workItem = await projects.request({
      action: 'createWorkItem',
      projectId: reply.project.id,
      name: 'Work item',
      description: '',
      assistanceMode: true
    })
    assert.deepEqual(workItem, { ok: true })
    const runId = crypto.randomUUID()
    const now = new Date().toISOString()
    const diff = { committedDiff: 'committed', workingTreeDiff: 'working' }
    const messages: unknown[] = []
    broadcastSavedState({ broadcast: (_channel, payload) => messages.push(payload) }, persistence)
    const saved = await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          implementationRuns: [
            {
              id: runId,
              status: 'completed',
              startedAt: now,
              finishedAt: now,
              turnId: null,
              actionLedger: [],
              profile: {
                target: { providerId: 'codex', modelId: 'test', effort: null },
                accessScope: 'workspace-write',
                interactionMode: 'autonomous',
                executionLimits: { wallClockMinutes: 90 }
              },
              stageResult: { content: 'done', changedFiles: [], acceptedAt: now, ...diff }
            }
          ]
        }))
      }
    }))
    assert.ok(saved.ok)
    const snapshot = await projects.request({ action: 'state' })
    assert.ok(snapshot.ok)
    assert.deepEqual(messages, [snapshot])
    assert.deepEqual(snapshot.workItems[0].implementationRuns[0].stageResult, {
      content: 'done',
      changedFiles: [],
      acceptedAt: now
    })
    assert.equal(workItem.ok && (await readWorkItems(projects)).length, 1)
    const [{ id: editedId }] = await readWorkItems(projects)
    for (const { base, ...change } of [
      { description: '<p>From one view</p>', base: { description: '' } },
      { name: 'From another', base: { name: 'Work item' } }
    ])
      assert.deepEqual(
        await projects.request({ action: 'editWorkItem', workItemId: editedId, ...change, base }),
        {
          ok: true
        }
      )
    const [partlyEdited] = await readWorkItems(projects)
    assert.equal(partlyEdited.name, 'From another')
    assert.equal(partlyEdited.description, '<p>From one view</p>')
    assert.equal(partlyEdited.assistanceMode, true)
    if (workItem.ok) {
      assert.equal(
        await projects.executionDirectory((await readWorkItems(projects))[0].projectId),
        await realpath(validRepository)
      )
    }
    const edited = await projects.request({
      action: 'edit',
      projectId: reply.project.id,
      name: '  Trimmed project  ',
      description: 'Updated',
      color: 'var(--color-project-2)',
      base: { name: 'Project', description: '', color: 'var(--color-project-1)' }
    })
    assert.equal(edited.ok, true)
    assert.equal(edited.ok && edited.project.name, 'Trimmed project')
    const concurrent = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        projects.request({
          action: 'create',
          name: `Concurrent ${index}`,
          description: '',
          color: 'var(--color-project-1)',
          repositoryLocation: validRepository
        })
      )
    )
    assert.equal(
      concurrent.every(({ ok }) => ok),
      true,
      JSON.stringify(concurrent)
    )
    const otherProject = concurrent[0]
    if (!workItem.ok || !otherProject.ok || !otherProject.project) return
    const otherWorkItem = await projects.request({
      action: 'createWorkItem',
      projectId: otherProject.project.id,
      name: 'Other Work Item',
      description: '',
      assistanceMode: false
    })
    if (!otherWorkItem.ok) return
    const workItemId = (await readWorkItems(projects))[0].id
    const otherWorkItemId = (await readWorkItems(projects)).find(
      ({ projectId }) => projectId === otherProject.project?.id
    )?.id
    assert.ok(otherWorkItemId)
    const crossProjectMove = await projects.request({
      action: 'moveWorkItem',
      workItemId,
      lifecycleState: 'planning',
      itemOrder: { planning: [workItemId], backlog: [otherWorkItemId] }
    })
    assert.equal(crossProjectMove.ok, false)
    if (!crossProjectMove.ok) assert.equal(crossProjectMove.error, 'Invalid Work Item ordering.')

    const manualMove = await projects.request({
      action: 'moveWorkItem',
      workItemId: otherWorkItemId,
      lifecycleState: 'planning',
      itemOrder: { planning: [otherWorkItemId] }
    })
    assert.equal(manualMove.ok, true)
    if (manualMove.ok)
      assert.equal(
        (await readWorkItems(projects)).find(({ id }) => id === otherWorkItemId)?.timeline.at(-1)
          ?.type,
        'moved_to_planning'
      )
    const persisted = await persistence.load()
    assert.equal(persisted.ok && persisted.value.projects.length, 21)
    assert.equal(
      await projects.executionDirectory(reply.project.id),
      await realpath(validRepository)
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('renderer contracts accept Project identity but reject arbitrary execution directories', () => {
  const projectId = crypto.randomUUID()
  assert.equal(
    projectRequestSchema.safeParse({ action: 'deleteEverything', repositoryLocation: tmpdir() })
      .success,
    false
  )
  assert.equal(
    projectRequestSchema.safeParse({
      action: 'create',
      name: '   ',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: tmpdir()
    }).success,
    false
  )
  assert.equal(
    conversationRequestSchema.safeParse({
      action: 'send',
      projectId,
      prompt: 'task',
      cwd: tmpdir()
    }).success,
    false
  )
  assert.equal(
    conversationRequestSchema.safeParse({
      action: 'send',
      projectId,
      prompt: 'task'
    }).success,
    true
  )
})

test('creation routes initial statuses to the selected project and orders items within their status', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-starting-status-'))
  try {
    const projects = new ProjectService(new PersistenceService(directory))
    const createProject = (name: string): Promise<ProjectReply<'create'>> =>
      projects.request({
        action: 'create',
        name,
        description: '',
        color: 'var(--color-project-1)',
        repositoryLocation: process.cwd()
      })
    const first = await createProject('First')
    const second = await createProject('Second')
    assert.ok(first.ok && second.ok)
    if (!first.ok || !second.ok) return
    for (const lifecycleState of [
      'draft',
      'planning',
      'implementing',
      'review',
      'completed'
    ] as const) {
      for (let index = 0; index < 2; index++) {
        const name = `${lifecycleState} ${index}`
        const reply = await projects.request({
          action: 'createWorkItem',
          projectId: second.project.id,
          name,
          description: '',
          assistanceMode: false,
          lifecycleState
        })
        assert.ok(reply.ok)
        if (!reply.ok) continue
        const item = (await readWorkItems(projects)).find((item) => item.name === name)!
        assert.equal(item.projectId, second.project.id)
        assert.equal(getWorkItemLifecycle(item.timeline), lifecycleState)
        assert.equal(item.ordering, index)
        assert.equal(
          (await readWorkItems(projects)).some((item) => item.projectId === first.project.id),
          false
        )
      }
    }
    const assisted = await projects.request({
      action: 'createWorkItem',
      projectId: second.project.id,
      name: 'Assisted',
      description: '',
      assistanceMode: true,
      lifecycleState: 'completed'
    })
    assert.ok(assisted.ok)
    if (assisted.ok)
      assert.equal(
        getWorkItemLifecycle(
          (await readWorkItems(projects)).find((item) => item.name === 'Assisted')!.timeline
        ),
        'draft'
      )
    const defaulted = projectRequestSchema.parse({
      action: 'createWorkItem',
      projectId: second.project.id,
      name: 'Default',
      description: '',
      assistanceMode: false
    })
    assert.ok(defaulted.action === 'createWorkItem')
    if (defaulted.action === 'createWorkItem') assert.equal(defaulted.lifecycleState, 'draft')
    assert.equal(
      projectRequestSchema.safeParse({ ...defaulted, lifecycleState: 'implementation_failed' })
        .success,
      false
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('archive preserves completed work across restart, excludes it from ordering and restores it last', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-archive-'))
  try {
    const projects = new ProjectService(new PersistenceService(directory))
    const created = await projects.request({
      action: 'create',
      name: 'Archive',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: process.cwd()
    })
    assert.ok(created.ok)
    for (const name of ['First', 'Second', 'Third']) {
      assert.ok(
        (
          await projects.request({
            action: 'createWorkItem',
            projectId: created.project.id,
            name,
            description: 'Keep this',
            assistanceMode: false,
            lifecycleState: 'completed'
          })
        ).ok
      )
    }
    const [first, second, third] = await readWorkItems(projects)
    const archive = { action: 'archiveWorkItem', workItemId: first.id } as const
    const restore = { action: 'restoreWorkItem', workItemId: first.id } as const
    assert.deepEqual(await trackWorkItemOperation(first.id, () => projects.request(archive)), {
      ok: false,
      error: 'Stop the agent first'
    })
    assert.deepEqual((await readWorkItems(projects))[0], first)
    assert.ok((await projects.request(archive)).ok)
    assert.ok((await projects.request({ ...restore, undo: true })).ok)
    assert.equal((await readWorkItems(projects))[0].ordering, 0)
    assert.ok((await projects.request(archive)).ok)
    const reopened = new ProjectService(new PersistenceService(directory))
    const [saved] = await readWorkItems(reopened)
    assert.ok(saved.archivedAt)
    assert.deepEqual(saved, { ...first, archivedAt: saved.archivedAt })
    const move = {
      action: 'moveWorkItem',
      workItemId: third.id,
      lifecycleState: 'completed',
      itemOrder: { done: [third.id, second.id] }
    } as const
    assert.ok((await reopened.request(move)).ok)
    assert.equal(
      (await reopened.request({ ...move, workItemId: first.id, lifecycleState: 'draft' })).ok,
      false
    )
    assert.ok((await reopened.request(restore)).ok)
    const [restored] = await readWorkItems(reopened)
    assert.equal(restored.archivedAt, undefined)
    assert.equal(restored.ordering, 2)
    assert.deepEqual(restored.timeline, first.timeline)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('setOverride saves only validated entries for one Project and null removes the entry', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-overrides-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const projects = new ProjectService(new PersistenceService(directory))
  const create = async (name: string): Promise<Project> => {
    const repositoryLocation = join(directory, name)
    await execute('git', ['init', repositoryLocation])
    const created = await projects.request({
      action: 'create',
      name,
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation
    })
    assert.ok(created.ok)
    assert.deepEqual(created.project.overrides, {})
    return created.project
  }
  const { id: projectId } = await create('Daily Briefing')
  await create('Other')
  const key = 'git.pullRequestSummaryTarget'
  const command = { action: 'setOverride', projectId, key } as const
  const read = async (): Promise<Project['overrides'][]> => {
    const state = await new ProjectService(new PersistenceService(directory)).request({
      action: 'state'
    })
    assert.ok(state.ok)
    return state.projects.map((project) => project.overrides)
  }
  const override = { value: { providerId: 'codex', modelId: 'summary', effort: null } } as const
  assert.ok((await projects.request({ ...command, override })).ok)
  for (const invalid of [
    { key: 'git.commitMessageTarget', override },
    { override: { value: 42 } },
    { override: {} }
  ]) {
    assert.equal((await projects.request({ ...command, ...invalid })).ok, false)
  }
  assert.deepEqual(await read(), [{ [key]: override }, {}])
  assert.ok((await projects.request({ ...command, override: { value: null } })).ok)
  assert.deepEqual(await read(), [{ [key]: { value: null } }, {}])
  assert.ok((await projects.request({ ...command, override: null })).ok)
  assert.deepEqual(await read(), [{}, {}])
})
