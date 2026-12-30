import { readWorkItems } from '../../support/readWorkItems.ts'
import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { createConversationService } from '../../support/conversationService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { implementationPlanSections } from '../../../src/shared/workItems/implementationPlan.ts'
import { mkdir, mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillMethods, skillIdentity } from '../../../src/main/conversations/skills/SkillMethods.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { CodexProcess } from '../../../src/main/providers/codex/CodexProcess.ts'
import { emptySkillMethod, type InstalledSkill } from '../../../src/shared/skillMethods.ts'
import {
  executionInputSchema,
  type ExecutionInput
} from '../../../src/shared/ideas/executionInput.ts'
import {
  conversationRecordSchema,
  conversationTurnRecordSchema,
  type Conversation,
  type ConversationRecord
} from '../../../src/shared/conversations.ts'
import type { Run } from '../../../src/shared/workItems/runs.ts'
import { startFakeCodex } from '../../support/startFakeCodex.ts'
import { waitFor } from '../../support/waitFor.ts'

const execute = promisify(execFile)

jest.setTimeout(45_000)

function executionInput(): ExecutionInput {
  return executionInputSchema.parse({
    id: randomUUID(),
    ideaId: randomUUID(),
    specificationRevisionId: randomUUID(),
    breakdownRevisionId: randomUUID(),
    ticket: {
      id: randomUUID(),
      title: 'Accepted task',
      objective: 'Accepted scope',
      exclusions: 'No publication',
      acceptanceCriteria: ['Verify scope'],
      requirementIds: [randomUUID()],
      decisionIds: [],
      blockers: []
    },
    problem: 'Original problem',
    intendedBehavior: 'Accepted behavior',
    constraints: 'Human approval',
    nonGoals: 'No extra work',
    requirements: [],
    decisions: [],
    methods: {
      planning: emptySkillMethod('planning'),
      implementation: emptySkillMethod('implementation')
    },
    blockerWorkItemIds: [],
    createdAt: new Date().toISOString()
  })
}

test('accepted input survives provider session loss outside history truncation and retains an immutable Turn snapshot', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-input-handoff-'))
  const input = executionInput()
  const child = startFakeCodex('ideaHandoff', directory)
  const conversation = new RuntimeConversation(null, () => {})
  try {
    const connect = async (): Promise<{ process: CodexProcess }> => ({ process: child })
    await conversation.send({
      prompt: 'Start planning',
      cwd: directory,
      connect,
      permission: 'allowAll',
      executionInput: input
    })
    await conversation.whenFinished()
    expect(conversation.finalAssistantText).toContain(`Immutable accepted Idea input ${input.id}`)
    input.problem = 'Mutated caller value'
    expect(conversation.projection().turns[0].executionInput?.problem).toBe('Original problem')
    await conversation.send({
      prompt: 'Continue planning',
      cwd: directory,
      connect,
      permission: 'allowAll',
      executionInput: conversation.projection().turns[0].executionInput
    })
    await conversation.whenFinished()
    expect(conversation.finalAssistantText).toContain(
      'This is a new session for an existing Conversation'
    )
    expect(conversation.finalAssistantText).toContain(
      `Current request:\nContinue planning\n\nImmutable accepted Idea input ${input.id}`
    )
    const turn = conversation.projection().turns.at(-1)!
    const { prompt: _prompt, assistantText: _assistantText, ...record } = turn
    void _prompt
    void _assistantText
    expect(conversationTurnRecordSchema.parse(record).executionInput?.problem).toBe(
      'Original problem'
    )
  } finally {
    conversation.dispose()
    await child.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

describe('a Work Item from an Idea', () => {
  const target = { providerId: 'codex' as const, modelId: 'test-model', effort: null }
  const children: CodexProcess[] = []
  let directory: string
  let repository: string
  let persistence: PersistenceService
  let projects: ProjectService
  let service: ConversationService
  let input: ExecutionInput
  let skill: InstalledSkill
  let blocked: boolean
  let estimateDescription: string
  /** The Work Item whose planning Conversation already proposes a plan. */
  let plannedItemId: string
  let proposal: { conversationId: string; proposalId: string }
  let unplannedItemId: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'cubit-run-handoff-'))
    repository = join(directory, 'repository')
    persistence = new PersistenceService(join(directory, 'state'))
    projects = new ProjectService(persistence)
    blocked = false
    estimateDescription = ''
    await createRepository()
    const project = await projects.request({
      action: 'create',
      name: 'Repo',
      description: '',
      color: 'theme',
      repositoryLocation: repository
    })
    if (!project.ok || !project.project) throw new Error('Project missing')
    const projectId = project.project.id
    plannedItemId = await createWorkItem(projectId, 'Accepted task')
    unplannedItemId = await createWorkItem(projectId, 'Plan with captured scope')

    const path = join(repository, 'plan-method', 'SKILL.md')
    skill = {
      id: skillIdentity('repo', path),
      name: 'plan-method',
      description: 'Planning',
      scope: 'repo',
      path
    }
    input = executionInput()
    for (const slot of ['planning', 'implementation'] as const)
      input.methods[slot] = await new SkillMethods(persistence.captures).pin(
        [skill],
        [skill],
        slot,
        1
      )
    const planning = proposedPlan(projectId)
    proposal = { conversationId: planning.id, proposalId: planning.turns[0].id }
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: [planning],
        workItems: state.workItems.map((item) => ({ ...item, executionInput: input }))
      }
    }))
    service = createConversationService({
      executionDirectory: (id) => projects.executionDirectory(id),
      connect: async () => {
        const child = startFakeCodex('ideaHandoff', directory)
        children.push(child)
        return { process: child }
      },
      persistence,
      targets: () => [{ ...target, name: 'Test', efforts: null, defaultEffort: null }],
      defaultTarget: () => target,
      workItemDirectory: async (id) => {
        if (blocked) throw new UserFacingError('Prerequisite base is stale.')
        return projects.workspaces.directory(id)
      },
      prepareWorkItemDirectory: (id) => projects.workspaces.prepare(id),
      estimateDifficulty: async (value) => {
        estimateDescription = value.workItemDescription
        return {
          difficulty: 'easy',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          rationale: 'Accepted scoped work',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 90 }
        }
      }
    })
    expect((await service.load()).ok).toBe(true)
  })

  afterEach(async () => {
    await service?.flush()
    await Promise.all(children.splice(0).map((child) => child.stop()))
    await rm(directory, { recursive: true, force: true })
  })

  async function createRepository(): Promise<void> {
    const git = (...args: string[]): Promise<unknown> =>
      execute('git', ['-C', repository, ...args], { windowsHide: true })
    await mkdir(join(repository, 'plan-method'), { recursive: true })
    await git('init')
    await git('config', 'user.name', 'Test')
    await git('config', 'user.email', 'test@example.com')
    await writeFile(join(repository, 'plan-method', 'SKILL.md'), '# Plan accepted scope')
    await writeFile(
      join(repository, 'plan-method', 'cubit-skill.json'),
      JSON.stringify({ slots: ['planning', 'implementation'] })
    )
    await git('add', '.')
    await git('commit', '-m', 'Base')
  }

  async function createWorkItem(projectId: string, name: string): Promise<string> {
    const reply = await projects.request({
      action: 'createWorkItem',
      projectId,
      name,
      description: 'Short label',
      assistanceMode: true
    })
    if (!reply.ok) throw new Error(reply.error)
    return (await readWorkItems(projects)).find((item) => item.name === name)!.id
  }

  function proposedPlan(projectId: string): ConversationRecord {
    const now = new Date().toISOString()
    const proposalId = randomUUID()
    return conversationRecordSchema.parse({
      id: randomUUID(),
      projectId,
      title: 'Planning',
      titleIsCustom: true,
      purpose: 'planning',
      workItemId: plannedItemId,
      turns: [
        {
          id: proposalId,
          messages: [],
          implementationPlan: implementationPlanSections
            .map((heading) => `## ${heading}\n\nImplement accepted scope.`)
            .join('\n\n'),
          executionInput: input,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: proposalId,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })
  }

  /** Waits until a Conversation finished this many Turns and their Run is saved. */
  async function completed(conversationId: string, turns: number): Promise<Conversation> {
    const conversation = await waitFor(async () => {
      const reply = await service.request({ action: 'read', conversationId })
      const conversation = reply.ok ? reply.conversation : null
      return conversation?.status === 'completed' && conversation.turns.length >= turns
        ? conversation
        : null
    })
    await service.flush()
    return conversation
  }

  async function startPlanning(): Promise<string> {
    const reply = await service.request({
      action: 'startPlanning',
      workItemId: unplannedItemId,
      estimateTarget: target,
      planningTarget: target
    })
    if (!reply.ok || !reply.conversation) throw new Error(JSON.stringify(reply))
    await completed(reply.conversation.id, 1)
    return reply.conversation.id
  }

  async function implement(): Promise<string> {
    const reply = await service.request({ action: 'acceptPlan', ...proposal, target })
    if (!reply.ok || !reply.conversation) throw new Error(JSON.stringify(reply))
    await completed(reply.conversation.id, 1)
    return reply.conversation.id
  }

  async function runs(): Promise<Run[]> {
    const saved = await persistence.load()
    if (!saved.ok) throw new Error('State missing')
    return saved.value.workItems.find(({ id }) => id === plannedItemId)!.implementationRuns
  }

  async function changeScope(problem: string): Promise<void> {
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          executionInput: { ...input, id: randomUUID(), problem }
        }))
      }
    }))
  }

  async function selectPreset(...slots: Array<'planning' | 'implementation'>): Promise<void> {
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: state.projects.map((project) => ({
          ...project,
          skillPreset: {
            name: 'Matt',
            version: 1,
            // The methods in the accepted input were captured at revision 1.
            revision: 2,
            selections: Object.fromEntries(slots.map((slot) => [slot, skill]))
          }
        }))
      }
    }))
  }

  test('is estimated, planned and refined with its accepted input and method', async () => {
    const id = await startPlanning()
    expect(estimateDescription).toContain(`Immutable accepted Idea input ${input.id}`)
    expect(
      await service.request({ action: 'send', conversationId: id, prompt: 'Refine accepted scope' })
    ).toMatchObject({ ok: true })
    const { turns } = await completed(id, 2)
    for (const turn of turns) {
      expect(turn.executionInput).toEqual(input)
      expect(turn.method?.dispatched).toEqual(input.methods.planning.inputs)
    }
    expect(turns[0].assistantText).toContain('plan-method')
    const saved = join(directory, 'state', 'persistence')
    const digest = input.methods.planning.selected[0].digest
    const document = await readFile(join(saved, 'app-state.json'), 'utf8')
    expect(document.split(digest).length).toBeGreaterThan(3)
    expect(document).not.toContain('"files":')
    expect(await readdir(join(saved, 'skill-captures'))).toEqual([digest + '.json'])
  })

  test('is implemented from the accepted input with the method of its own workspace', async () => {
    await implement()
    const [run] = await runs()
    expect(run.executionInput).toEqual(input)
    const workspace = await projects.workspaces.directory(plannedItemId)
    const method = run.method!.selected[0]
    expect(method.path).toBe(join(workspace, 'plan-method', 'SKILL.md'))
    expect(method.digest).not.toBe(input.methods.implementation.selected[0].digest)
  })

  test('continues in a new provider session from the input of its Run, once it is ready', async () => {
    const id = await implement()
    await changeScope('Later unrelated scope')
    const send = { action: 'send', conversationId: id, prompt: 'Continue' } as const
    blocked = true
    expect(await service.request(send)).toMatchObject({
      ok: false,
      error: expect.stringContaining('stale')
    })
    blocked = false
    expect(await service.request(send)).toMatchObject({ ok: true })
    const turn = (await completed(id, 2)).turns.at(-1)!
    expect(turn.executionInput).toEqual(input)
    expect(turn.assistantText).toContain(
      `Current request:\nContinue\n\nImmutable accepted Idea input ${input.id}`
    )
    expect(turn.assistantText).not.toContain('Later unrelated scope')
    const workspace = await projects.workspaces.directory(plannedItemId)
    expect(turn.assistantText).toContain(
      join(workspace, 'plan-method', 'SKILL.md').replaceAll('\\', '\\\\')
    )
  })

  test('keeps its accepted scope when a changed implementation method restarts it', async () => {
    const id = await implement()
    await changeScope('Later unrelated scope')
    const workspace = await projects.workspaces.directory(plannedItemId)
    const content = '# Newly reviewed implementation method'
    await writeFile(join(workspace, 'plan-method', 'SKILL.md'), content)
    expect(
      await service.request({ action: 'send', conversationId: id, prompt: 'Continue' })
    ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
    await selectPreset('implementation')
    expect(await service.request({ action: 'restartMethod', conversationId: id })).toMatchObject({
      ok: true
    })
    await completed(id, 2)
    const [first, second, ...others] = await runs()
    expect(others).toEqual([])
    expect(first.executionInput).toEqual(input)
    expect(second.executionInput?.id).not.toBe(input.id)
    expect(second.executionInput?.problem).toBe('Original problem')
    expect(
      (
        await persistence.captures.read(
          second.executionInput!.methods.implementation.selected[0].digest
        )
      )[0].content
    ).toBe(content)
  })

  test('takes its current scope when a changed planning method restarts planning', async () => {
    await implement()
    const before = await runs()
    const id = await startPlanning()
    await changeScope('Later accepted scope')
    const content = '# Newly reviewed planning method'
    await writeFile(join(repository, 'plan-method', 'SKILL.md'), content)
    await selectPreset('planning')
    expect(
      await service.request({ action: 'send', conversationId: id, prompt: 'Refine scope' })
    ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
    expect(await service.request({ action: 'restartMethod', conversationId: id })).toMatchObject({
      ok: true
    })
    const { turns } = await completed(id, 2)
    expect(turns[0].executionInput).toEqual(input)
    const next = turns.at(-1)!.executionInput!
    expect(next.id).not.toBe(input.id)
    expect(next.problem).toBe('Later accepted scope')
    expect(
      (await persistence.captures.read(next.methods.planning.selected[0].digest))[0].content
    ).toBe(content)
    expect(await runs()).toEqual(before)
  })
})
