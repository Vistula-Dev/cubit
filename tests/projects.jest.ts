import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { projectRequestSchema } from '../src/shared/projects.ts'
import { conversationRequestSchema } from '../src/shared/conversations.ts'

const execute = promisify(execFile)

test('public Project commands reject unusable repositories and retain the canonical checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-projects-'))
  const validRepository = join(directory, 'valid')
  const otherRepository = join(directory, 'other')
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
    await execute('git', ['init', otherRepository])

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
    assert.equal(workItem.ok, true)
    assert.equal(workItem.ok && workItem.workItems.length, 1)
    const edited = await projects.request({
      action: 'edit',
      projectId: reply.project.id,
      name: '  Trimmed project  ',
      description: 'Updated',
      color: 'var(--color-project-2)'
    })
    assert.equal(edited.ok, true)
    assert.equal(edited.ok && edited.project?.name, 'Trimmed project')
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
    const workItemId = workItem.workItems[0].id
    const otherWorkItemId = otherWorkItem.workItems.find(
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

    const persisted = await persistence.load()
    assert.equal(persisted.ok && persisted.value.projects.length, 21)
    const injected = await persistence.saveRendererState({
      projects: [{ ...reply.project, repositoryLocation: otherRepository }],
      workItems: []
    })
    assert.equal(injected.ok, false)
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
