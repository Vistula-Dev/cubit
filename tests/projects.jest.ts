import { getWorkItemLifecycle } from '../src/shared/workItemLifecycle.ts'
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
    assert.equal(workItem.ok, true)
    assert.equal(workItem.ok && workItem.workItems.length, 1)
    if (workItem.ok) {
      assert.equal(
        (await projects.executionProposalContext(workItem.workItems[0].id)).cwd,
        await realpath(validRepository)
      )
      await assert.rejects(
        projects.implementationPlanContext(workItem.workItems[0].id),
        /valid Execution Proposal/
      )
    }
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

    const manualMove = await projects.request({
      action: 'moveWorkItem',
      workItemId: otherWorkItemId,
      lifecycleState: 'planning',
      itemOrder: { planning: [otherWorkItemId] }
    })
    assert.equal(manualMove.ok, true)
    if (manualMove.ok)
      assert.equal(
        manualMove.workItems.find(({ id }) => id === otherWorkItemId)?.timeline.at(-1)?.type,
        'moved_to_planning'
      )

    const runId = crypto.randomUUID()
    await projects.recordAgentRun({
      kind: 'execution_proposal',
      runId,
      workItemId,
      status: 'running'
    })
    await projects.recordAgentRun({
      kind: 'execution_proposal',
      runId,
      workItemId,
      status: 'running'
    })
    const stateWithRun = await projects.request({ action: 'state' })
    assert.equal(stateWithRun.ok, true)
    if (stateWithRun.ok)
      assert.deepEqual(
        stateWithRun.workItems
          .find(({ id }) => id === workItemId)
          ?.timeline.filter(({ agentRunId }) => agentRunId === runId)
          .map(({ type }) => type),
        ['execution_proposal_requested']
      )
    await projects.recordAgentRun({
      kind: 'execution_proposal',
      runId,
      workItemId,
      status: 'completed',
      result: {
        difficulty: 'easy',
        modelCategory: 'balanced',
        reasoningEffort: 'medium',
        rationale: 'A bounded repository change.',
        uncertainty: 'low',
        missingContext: '',
        executionLimits: { wallClockMinutes: 45 }
      }
    })
    const planContext = await projects.implementationPlanContext(workItemId)
    assert.equal(planContext.workItemName, 'Work item')
    assert.equal(planContext.executionProposal.difficulty, 'easy')

    const firstPlanRunId = crypto.randomUUID()
    const planTarget = { providerId: 'codex', modelId: 'gpt-5', effort: 'high' } as const
    await projects.recordAgentRun(
      {
        kind: 'implementation_plan',
        runId: firstPlanRunId,
        workItemId,
        status: 'running'
      },
      planTarget
    )
    await projects.recordAgentRun({
      kind: 'implementation_plan',
      runId: firstPlanRunId,
      workItemId,
      status: 'completed',
      result: '## Scope\n\nFirst plan.'
    })
    const stateWithPlanTarget = await projects.request({ action: 'state' })
    assert.equal(stateWithPlanTarget.ok, true)
    if (stateWithPlanTarget.ok) {
      const request = stateWithPlanTarget.workItems
        .find(({ id }) => id === workItemId)
        ?.timeline.find(({ agentRunId }) => agentRunId === firstPlanRunId)
      assert.deepEqual(
        request?.type === 'implementation_plan_requested' ? request.payload?.target : null,
        planTarget
      )
    }
    const emptyRejection = await projects.request({
      action: 'rejectImplementationPlan',
      workItemId,
      comment: '   '
    })
    assert.equal(emptyRejection.ok, false)
    const rejected = await projects.request({
      action: 'rejectImplementationPlan',
      workItemId,
      comment: 'Add the missing validation step.'
    })
    assert.equal(rejected.ok, true)
    const correction = await projects.implementationPlanContext(workItemId)
    assert.equal(correction.previousPlan, '## Scope\n\nFirst plan.')
    assert.equal(correction.rejectionComment, 'Add the missing validation step.')

    const secondPlanRunId = crypto.randomUUID()
    await projects.recordAgentRun({
      kind: 'implementation_plan',
      runId: secondPlanRunId,
      workItemId,
      status: 'running'
    })
    await projects.recordAgentRun({
      kind: 'implementation_plan',
      runId: secondPlanRunId,
      workItemId,
      status: 'completed',
      result: '## Scope\n\nCorrected plan.'
    })
    const accepted = await projects.request({ action: 'acceptImplementationPlan', workItemId })
    assert.equal(accepted.ok, true)
    const repeatedDecision = await projects.request({
      action: 'rejectImplementationPlan',
      workItemId,
      comment: 'Too late.'
    })
    assert.equal(repeatedDecision.ok, false)

    const reset = await projects.request({ action: 'resetWorkItem', workItemId })
    assert.equal(reset.ok, true)
    if (reset.ok) {
      const resetWorkItem = reset.workItems.find(({ id }) => id === workItemId)
      assert.equal(resetWorkItem?.timeline.at(-1)?.type, 'moved_to_draft')
      assert.equal(
        resetWorkItem?.timeline.some(({ type }) => type === 'execution_proposal_ready'),
        true
      )
    }
    await assert.rejects(projects.implementationPlanContext(workItemId), /valid Execution Proposal/)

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
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-starting-status-'))
  try {
    const projects = new ProjectService(new PersistenceService(directory))
    const createProject = (name: string): ReturnType<ProjectService['request']> =>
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
        const item = reply.workItems.find((item) => item.name === name)!
        assert.equal(item.projectId, second.project.id)
        assert.equal(getWorkItemLifecycle(item.timeline), lifecycleState)
        assert.equal(item.ordering, index)
        assert.equal(
          reply.workItems.some((item) => item.projectId === first.project.id),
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
        getWorkItemLifecycle(assisted.workItems.find((item) => item.name === 'Assisted')!.timeline),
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
