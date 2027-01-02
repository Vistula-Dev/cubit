import { planningConversation } from '../../support/planningConversation.ts'
import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import { implementationPlanSections } from '../../../src/shared/workItems/implementationPlan.ts'
import { workItemSchema } from '../../../src/shared/projects.ts'
import {
  getPlanningProposal,
  isPlanningEstimatePending
} from '../../../src/shared/workItems/planning.ts'
import { getWorkItemLifecycle } from '../../../src/shared/workItems/workItemLifecycle.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { createConversationService } from '../../support/conversationService.ts'
import {
  removeTemporaryPersistence,
  saveProject,
  temporaryPersistence
} from '../../support/persistence.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { CodexProcess } from '../../../src/main/providers/codex/CodexProcess.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import {
  conversationRequestSchema,
  type ConversationEvent,
  type OpenConversationReply,
  type ConversationSummary
} from '../../../src/shared/conversations.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../src/shared/workItems/workItemTimeline.ts'
import { completeCurrentTurn, createFakeRuntime } from '../../support/fakeRuntime.ts'
import { startFakeCodex } from '../../support/startFakeCodex.ts'
import { waitFor } from '../../support/waitFor.ts'

const executeFile = promisify(execFile)

afterAll(removeTemporaryPersistence)

interface ConversationFixture {
  persistence: PersistenceService
  child: CodexProcess
  events: ConversationEvent[]
  service: ConversationService
  skillEvents: Array<{
    projectId: string
    skills: Array<{ name: string; description: string }>
    target: null | { providerId: string; modelId: string; effort: string | null }
  }>
}

async function createFixture(
  repository: string,
  projectId?: string,
  env = process.env
): Promise<ConversationFixture> {
  const events: ConversationEvent[] = []
  const skillEvents: ConversationFixture['skillEvents'] = []
  let codexExited = (): void => {}
  const child = startFakeCodex('conversations', repository, {
    env,
    stopped: () => codexExited()
  })
  const persistence = temporaryPersistence()
  if (projectId) await saveProject(persistence, projectId, repository)
  const service = createConversationService({
    persistence,
    executionDirectory: async (requestedProjectId) => {
      if (projectId) expect(requestedProjectId).toBe(projectId)
      return repository
    },
    connect: async () => ({ process: child, model: projectId ? 'configured-model' : undefined }),
    emit: (event) => events.push(event),
    emitSkills: (event) => skillEvents.push(event)
  })
  codexExited = () => service.codexExited()
  return { child, events, service, skillEvents, persistence }
}

describe('public Conversation contract', () => {
  test('retries a failed Turn only once with its saved image and the current model', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-retry-'))
    const projectId = crypto.randomUUID()
    const child = startFakeCodex('conversations', repository)
    const events: ConversationEvent[] = []
    const persistence = temporaryPersistence()
    await saveProject(persistence, projectId, repository)
    const models: string[] = []
    const service = createConversationService({
      persistence,
      executionDirectory: async () => repository,
      targets: () =>
        ['first', 'second'].map((modelId) => ({
          providerId: 'codex',
          modelId,
          name: modelId,
          efforts: [],
          defaultEffort: null
        })),
      connect: async (target) => {
        models.push(target!.modelId)
        return { process: child, model: target!.modelId }
      },
      emit: (event) => events.push(event)
    })
    try {
      const attachment = { name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }
      const sent = await service.request({
        action: 'send',
        projectId,
        prompt: 'Inspect diagram',
        attachments: [attachment]
      })
      if (!sent.ok) throw new Error(sent.error)
      const conversationId = sent.conversation.id
      await waitFor(() => events.at(-1)?.conversation.status === 'failed')
      const turnId = sent.conversation.turns[0].id
      const target = { providerId: 'codex', modelId: 'second', effort: null } as const
      expect(
        await service.request({ action: 'selectTarget', conversationId, target })
      ).toMatchObject({ ok: true })
      const retry = (): Promise<OpenConversationReply> =>
        service.request({ action: 'retryTurn', conversationId, turnId, permission: 'restricted' })
      const results = await Promise.all([retry(), retry()])
      expect(events.some(({ conversation }) => conversation.retryingTurnId === turnId)).toBe(true)
      expect(results.filter((result) => result.ok)).toHaveLength(1)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const { turns, queuedMessages } = events.at(-1)!.conversation
      expect(queuedMessages).toEqual([])
      expect(turns).toHaveLength(2)
      expect(turns[1]).toMatchObject({
        retryOf: turnId,
        prompt: 'Inspect diagram',
        permission: 'restricted'
      })
      expect(models).toEqual(['first', 'second'])
      expect(
        await service.request({
          action: 'readAttachment',
          conversationId,
          turnId: turns[1].id,
          index: 0
        })
      ).toEqual({ ok: true, attachment })
      expect(await retry()).toMatchObject({ ok: false })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('names an unreadable saved file without starting or consuming the retry', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-retry-'))
    const projectId = crypto.randomUUID()
    const { child, events, service, persistence } = await createFixture(repository, projectId)
    try {
      const attachment = { name: 'missing.png', mimeType: 'image/png', data: 'YQ==' }
      const sent = await service.request({
        action: 'send',
        projectId,
        prompt: 'Inspect diagram',
        attachments: [attachment]
      })
      if (!sent.ok) throw new Error(sent.error)
      await waitFor(() => events.at(-1)?.conversation.status === 'failed')
      const conversationId = sent.conversation.id
      const turnId = sent.conversation.turns[0].id
      await persistence.deleteTurnAttachments(conversationId, turnId)
      const retry = (): Promise<OpenConversationReply> =>
        service.request({ action: 'retryTurn', conversationId, turnId })
      expect(await retry()).toMatchObject({
        ok: false,
        error: expect.stringContaining('missing.png')
      })
      expect(events.at(-1)?.conversation.turns).toHaveLength(1)
      expect(events.at(-1)?.conversation.retryingTurnId).toBeUndefined()
      await persistence.saveAttachments(conversationId, turnId, [attachment])
      expect(await retry()).toMatchObject({ ok: true })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retains installed internal helpers without exposing or explicitly dispatching them', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-method-helpers-'))
    const projectId = crypto.randomUUID()
    for (const name of ['review', 'model-only']) {
      await mkdir(join(repository, name))
      await writeFile(join(repository, name, 'SKILL.md'), '# Method content')
    }
    await writeFile(
      join(repository, 'review/cubit-skill.json'),
      JSON.stringify({ slots: ['review'], helpers: ['model-only'] })
    )
    const { service, child, events } = await createFixture(repository, projectId)
    try {
      const catalog = await service.request({ action: 'listSkills', projectId })
      expect(catalog.ok && catalog.skills?.map(({ name }) => name)).toEqual(['review'])
      expect(
        (await service.request({ action: 'send', projectId, prompt: '$review selected' })).ok
      ).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const method = events.at(-1)!.conversation.turns[0].method!
      expect(method.selected.map(({ name }) => name)).toEqual(['review', 'model-only'])
      expect(method.inputs).toEqual([method.selected[0].id])
      expect(method.dispatched).toEqual(method.inputs)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
  test('captures bounded method content and dispatches an explicitly identified duplicate', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-method-content-'))
    const projectId = crypto.randomUUID()
    await mkdir(join(repository, 'personal-review'))
    await writeFile(
      join(repository, 'personal-review/SKILL.md'),
      '# Personal review\nRead [contract](contract.md).'
    )
    await writeFile(join(repository, 'personal-review/contract.md'), 'Return proposed findings.')
    const { child, service, events } = await createFixture(repository, projectId, {
      ...process.env,
      DUPLICATE_SKILLS: '1'
    })
    try {
      const listed = await service.request({ action: 'listSkills', projectId })
      if (!listed.ok) throw new Error(listed.error)
      const selected = listed.skills!.find(({ scope }) => scope === 'user')!
      const reply = await service.request({
        action: 'send',
        projectId,
        prompt: `$review@${selected.id} selected`
      })
      expect(reply.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns.at(-1)?.method).toEqual({
        slot: null,
        presetRevision: null,
        inputs: [selected.id],
        dispatched: [selected.id],
        selected: [
          {
            ...selected,
            digest: expect.stringMatching(/^[a-f0-9]{64}$/)
          }
        ]
      })
      const conversation = events.at(-1)!.conversation
      const digest = conversation.turns.at(-1)!.method!.selected[0].digest
      expect(await service.request({ action: 'readCapture', digest })).toEqual({
        ok: true,
        files: [
          {
            path: join(repository, 'personal-review/SKILL.md'),
            content: '# Personal review\nRead [contract](contract.md).'
          },
          {
            path: join(repository, 'personal-review/contract.md'),
            content: 'Return proposed findings.'
          }
        ]
      })
      const listedConversations = await service.request({ action: 'list', projectId })
      if (!listedConversations.ok) throw new Error(listedConversations.error)
      expect(listedConversations.conversations[0]).not.toHaveProperty('turns')
      expect(
        await service.request({ action: 'read', conversationId: conversation.id })
      ).toMatchObject({ ok: true, conversation: { turns: conversation.turns } })
      expect(
        await service.request({ action: 'search', query: 'selected', fuzzy: false })
      ).toMatchObject({ ok: true, matches: [{ id: conversation.id }] })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('dispatches delegation-dependent methods when the native runtime enables multi-agent', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-delegation-method-'))
    await mkdir(join(repository, 'review'))
    await writeFile(join(repository, 'review/SKILL.md'), '# Review')
    await writeFile(
      join(repository, 'review/cubit-skill.json'),
      JSON.stringify({ slots: ['review'], tools: ['delegation'] })
    )
    const projectId = crypto.randomUUID()
    const { child, service, events } = await createFixture(repository, projectId, {
      ...process.env,
      DELEGATION_ENABLED: '1'
    })
    const listSkills = jest.spyOn(child, 'listSkills')
    try {
      const reply = await service.request({
        action: 'send',
        projectId,
        prompt: '$review selected'
      })
      expect(reply.ok).toBe(true)
      // The mention, the method and its last check share one read of the installed skills.
      expect(listSkills).toHaveBeenCalledTimes(1)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns.at(-1)?.method?.dispatched).toHaveLength(1)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test.each([
    'escape',
    'oversized',
    'missing helper',
    'symlink escape',
    'unsupported tools',
    'sensitive file',
    'sensitive alias'
  ])('blocks %s packages before native dispatch', async (scenario) => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-unsafe-method-'))
    const projectId = crypto.randomUUID()
    await mkdir(join(repository, 'review'))
    await writeFile(join(repository, 'outside.md'), 'outside package')
    await writeFile(
      join(repository, 'review/SKILL.md'),
      scenario === 'escape'
        ? '[escape](../outside.md)'
        : scenario === 'symlink escape'
          ? '[escape](linked/outside.md)'
          : scenario === 'oversized'
            ? 'x'.repeat(262145)
            : '# Method'
    )
    if (scenario === 'missing helper')
      await writeFile(
        join(repository, 'review/cubit-skill.json'),
        JSON.stringify({ slots: ['review'], helpers: ['not-installed'] })
      )
    if (scenario === 'unsupported tools')
      await writeFile(
        join(repository, 'review/cubit-skill.json'),
        JSON.stringify({ slots: ['review'], tools: ['delegation'] })
      )
    if (scenario === 'symlink escape')
      await symlink(repository, join(repository, 'review/linked'), 'junction')
    if (scenario === 'sensitive file') {
      await writeFile(join(repository, 'review/credentials.json'), '{"credential":"private"}')
      await writeFile(join(repository, 'review/SKILL.md'), '[support](credentials.json)')
    }
    if (scenario === 'sensitive alias') {
      await mkdir(join(repository, 'review/secrets'))
      await writeFile(join(repository, 'review/secrets/method.md'), 'private')
      await symlink(join(repository, 'review/secrets'), join(repository, 'review/safe'), 'junction')
      await writeFile(join(repository, 'review/SKILL.md'), '[support](safe/method.md)')
    }
    const { child, service, events } = await createFixture(repository, projectId)
    try {
      const reply = await service.request({
        action: 'send',
        projectId,
        prompt: '$review selected'
      })
      expect(reply).toEqual({
        ok: false,
        error: expect.stringMatching(
          /boundary|limit|missing helper|unsupported runtime tools|sensitive/
        )
      })
      expect(events.flatMap(({ conversation }) => conversation.turns)).toEqual([])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
  test('distinguishes duplicate skill names and refuses ambiguous direct mentions', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-duplicate-skills-'))
    const projectId = crypto.randomUUID()
    const { child, service } = await createFixture(repository, projectId, {
      ...process.env,
      DUPLICATE_SKILLS: '1'
    })
    try {
      const listed = await service.request({ action: 'listSkills', projectId })
      expect(listed.ok && listed.skills).toEqual([
        expect.objectContaining({
          name: 'review',
          scope: 'repo',
          path: `${repository}/review/SKILL.md`,
          id: expect.any(String)
        }),
        expect.objectContaining({
          name: 'review',
          scope: 'user',
          path: `${repository}/personal-review/SKILL.md`,
          id: expect.any(String)
        })
      ])
      const reply = await service.request({ action: 'send', projectId, prompt: '$review selected' })
      expect(reply).toEqual({ ok: false, error: expect.stringContaining('ambiguous') })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
  test('routes safe and unsafe command approvals by permission level', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-permissions-'))
    const child = startFakeCodex('conversations', repository, {
      env: { ...process.env, GOVERNED_WORKSPACE: repository }
    })
    const events: ReturnType<RuntimeConversation['projection']>[] = []
    const conversation = new RuntimeConversation(crypto.randomUUID(), (next) => {
      events.push(next)
    })
    try {
      await conversation.send({
        prompt: 'SUPERVISED safe',
        cwd: repository,
        connect: async () => ({ process: child }),
        permission: 'allowSafe'
      })
      await waitFor(() => events.at(-1)?.status === 'completed')
      expect(events.at(-1)?.turns.at(-1)?.activities.at(-1)?.status).toBe('completed')
      await conversation.send({
        prompt: 'SUPERVISED ask',
        cwd: repository,
        connect: async () => ({ process: child }),
        permission: 'alwaysAsk'
      })
      await waitFor(() => events.at(-1)?.turns.at(-1)?.activities.at(-1)?.status === 'pending')
      const waiting = events.at(-1)!.turns.at(-1)!
      expect(waiting.timing?.runningSince).toBeNull()
      const activityId = waiting.activities.at(-1)!.id
      await conversation.respondToPermission(activityId, 'allowOnce')
      expect(
        events.some(
          (event) =>
            event.turns.at(-1)?.id === waiting.id &&
            event.turns.at(-1)?.activities.at(-1)?.status === 'completed' &&
            typeof event.turns.at(-1)?.timing?.runningSince === 'number'
        )
      ).toBe(true)
      expect(waiting.timing?.runningSince).toBeNull()
      await waitFor(() => events.at(-1)?.status === 'completed')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('marks branches descended from the primary branch as owned', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-branches-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-worktree-labels-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const git = (args: string[]): Promise<unknown> => executeFile('git', args, { cwd: repository })
    try {
      await git(['init', '-b', 'primary'])
      await git(['config', 'user.email', 'test@example.com'])
      await git(['config', 'user.name', 'Test'])
      await writeFile(join(repository, 'file.txt'), 'primary')
      await git(['add', 'file.txt'])
      await git(['commit', '-m', 'primary'])
      const baseCommit = (
        await executeFile('git', ['rev-parse', 'HEAD'], { cwd: repository })
      ).stdout.trim()
      await git(['branch', 'child'])
      await git(['switch', '--orphan', 'unrelated'])
      await writeFile(join(repository, 'other.txt'), 'unrelated')
      await git(['add', 'other.txt'])
      await git(['commit', '-m', 'unrelated'])
      await git(['switch', 'primary'])
      const persistence = new PersistenceService(userData)
      expect(
        (
          await persistence.update((state) => ({
            ok: true,
            value: {
              ...state,
              projects: [
                {
                  id: projectId,
                  name: 'Project',
                  description: '',
                  color: 'theme',
                  repositoryLocation: repository
                }
              ],
              workItems: [
                {
                  id: workItemId,
                  projectId,
                  name: 'Make todo pink',
                  description: '',
                  assistanceMode: true,
                  ordering: 0,
                  timeline: [
                    createWorkItemTimelineEntry({
                      type: 'work_item_created',
                      description: 'Created.'
                    })
                  ],
                  promotion: null,
                  manualPlanningResult: null,
                  workspace: { baseCommit, branch: 'primary' },
                  implementationRuns: []
                }
              ]
            }
          }))
        ).ok
      ).toBe(true)
      const service = createConversationService({
        executionDirectory: async () => repository,
        connect: async () => {
          throw new Error('Unexpected connection')
        },
        persistence,
        workItemDirectory: async () => repository
      })
      const reply = await service.request({ action: 'gitContext', projectId, workItemId: null })
      expect(reply.ok && reply.gitContext?.worktreeLabel).toBe('Current checkout')
      expect(reply.ok && reply.gitContext?.branches).toEqual(
        expect.arrayContaining([
          { name: 'primary', owned: true },
          { name: 'child', owned: true },
          { name: 'unrelated', owned: false }
        ])
      )
      const managed = await service.request({ action: 'gitContext', projectId, workItemId })
      expect(managed.ok && managed.gitContext?.worktreeLabel).toBe('Make todo pink')
    } finally {
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('promotes once with immutable provenance and requires a model before plan acceptance', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-promotion-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-promotion-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await executeFile('git', ['init'], { cwd: repository })
    await writeFile(join(repository, 'dirty.txt'), 'dirty')
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: [
          {
            id: projectId,
            name: 'Project',
            description: '',
            color: 'theme',
            repositoryLocation: repository
          }
        ]
      }
    }))
    const { child, events } = await createFixture(repository, projectId)
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence
    })

    try {
      await service.load()
      const sent = await service.request({ action: 'send', projectId, prompt: 'Build the thing' })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const turnId = events.at(-1)!.conversation.turns[0].id
      const beforePromotion = await persistence.load()
      expect(beforePromotion.ok && beforePromotion.value.workItems).toEqual([])

      const promoted = await service.request({
        action: 'promote',
        conversationId: sent.conversation.id,
        turnId
      })
      expect(promoted.ok && promoted.conversation?.workItemId).toBeTruthy()
      expect(
        await service.request({
          action: 'promote',
          conversationId: sent.conversation.id,
          turnId
        })
      ).toEqual({ ok: false, error: 'Conversation is already bound to a Work Item.' })

      const accepted = await service.request({
        action: 'acceptPlan',
        conversationId: sent.conversation.id,
        proposalId: events
          .at(-1)!
          .conversation.turns.at(-1)!
          .messages.find(({ role }) => role === 'assistant')!.id
      })
      expect(accepted).toMatchObject({ ok: true, implementationTargetRequired: true })
      await service.request({ action: 'delete', conversationId: sent.conversation.id })
      const state = await persistence.load()
      expect(state.ok).toBe(true)
      if (!state.ok) return
      expect(state.value.workItems[0]).toMatchObject({
        name: 'Build the thing',
        description: '## Objective\n\nBuild the thing\n\n## Design\n\nHello world',
        promotion: {
          sourceConversationId: sent.conversation.id,
          dirtyFiles: ['?? dirty.txt'],
          planningResult: { content: 'Hello world', acceptedAt: null }
        },
        timeline: [{ type: 'work_item_created' }]
      })
      expect(state.value.conversations).toEqual([])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('discovers enabled skills by Project repository, refreshes invalidation, and invokes natively', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-skills-'))
    const projectId = crypto.randomUUID()
    const { child, events, service, skillEvents } = await createFixture(repository, projectId)
    await mkdir(join(repository, 'review'))
    await writeFile(join(repository, 'review/SKILL.md'), '# Review')

    try {
      const listed = await service.request({ action: 'listSkills', projectId })
      expect(listed).toEqual({
        ok: true,
        skills: [
          expect.objectContaining({
            name: 'review',
            description: 'Review the current change 1',
            scope: 'repo',
            id: expect.any(String),
            path: `${repository}/review/SKILL.md`
          })
        ]
      })
      await waitFor(() => skillEvents.at(-1)?.skills[0]?.description.endsWith('2') === true)

      const created = await service.request({
        action: 'send',
        projectId,
        prompt: '$review selected'
      })
      expect(created.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation?.status === 'completed')

      expect(
        conversationRequestSchema.safeParse({
          action: 'send',
          projectId,
          prompt: '$disabled selected',
          skillName: 'disabled'
        }).success
      ).toBe(false)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retains validated Model Target selection and rejects unavailable choices', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-target-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-target-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId)
    const targets = [
      {
        providerId: 'codex' as const,
        modelId: 'configured-model',
        name: 'Configured model',
        efforts: ['low', 'high'],
        defaultEffort: 'high'
      }
    ]
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async (selected) => ({
        process: child,
        model: selected?.modelId,
        effort: selected?.effort ?? undefined
      }),
      emit: (event) => events.push(event),
      persistence,
      targets: () => targets
    })

    try {
      await service.load()
      const created = await service.request({
        action: 'send',
        projectId,
        prompt: 'selected',
        target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
      })
      expect(created).toMatchObject({
        ok: true,
        conversation: {
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
        }
      })
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(
        await service.request({
          action: 'selectTarget',
          conversationId: created.conversation.id,
          target: { providerId: 'codex', modelId: 'missing-model', effort: null }
        })
      ).toEqual({ ok: false, error: 'Choose an available Model Target.' })
      expect(
        await service.request({
          action: 'selectTarget',
          conversationId: created.conversation.id,
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'ultra' }
        })
      ).toEqual({ ok: false, error: 'Choose a supported reasoning effort.' })

      const restarted = createConversationService({
        executionDirectory: async () => repository,
        connect: async () => ({ process: child }),
        persistence,
        targets: () => targets
      })
      await restarted.load()
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
        }
      })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('blocks Send before creating a Turn when the retained target is unavailable', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-unavailable-target-'))
    const projectId = crypto.randomUUID()
    const { child, events } = await createFixture(repository, projectId)
    let available = true
    let connections = 0
    const target = {
      providerId: 'opencode' as const,
      modelId: 'qwen',
      name: 'Qwen',
      efforts: null,
      defaultEffort: null
    }
    const persistence = temporaryPersistence()
    await saveProject(persistence, projectId, repository)
    const service = createConversationService({
      persistence,
      executionDirectory: async () => repository,
      connect: async () => {
        connections++
        return { process: child }
      },
      emit: (event) => events.push(event),
      targets: () => (available ? [target] : [])
    })

    try {
      const created = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(created.conversation.target).toEqual({
        providerId: 'opencode',
        modelId: 'qwen',
        effort: null
      })

      available = false
      expect(
        await service.request({
          action: 'send',
          conversationId: created.conversation.id,
          prompt: 'must not run'
        })
      ).toEqual({
        ok: false,
        error: 'The selected Model Target is unavailable. Retry or choose another target.'
      })
      const read = await service.request({
        action: 'read',
        conversationId: created.conversation.id
      })
      expect(read.ok && read.conversation?.turns).toHaveLength(1)
      expect(connections).toBe(1)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('separates agent messages into paragraphs while keeping their streamed chunks together', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-paragraphs-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)
    try {
      const reply = await service.request({
        action: 'send',
        projectId,
        prompt: 'paragraphs'
      })
      expect(reply.ok).toBe(true)
      if (!reply.ok || !reply.conversation) throw new Error('Conversation did not start.')
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const turn = events.at(-1)!.conversation.turns[0]
      expect(turn.assistantText).toBe('Hello world\n\nAnother message.')
      expect(turn.messages.find(({ role }) => role === 'assistant')?.content).toBe(
        turn.assistantText
      )
      await service.request({
        action: 'send',
        conversationId: reply.conversation.id,
        prompt: 'immediate'
      })
      await waitFor(
        () =>
          events.at(-1)?.conversation.turns.length === 2 &&
          events.at(-1)?.conversation.status === 'completed'
      )
      expect(events.at(-1)!.conversation.turns[1].assistantText).toBe('Hello world')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('uses finalized replies to correct partial streams without duplication', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-final-response-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)
    try {
      await service.request({
        action: 'send',
        projectId,
        prompt: 'FINAL_RESPONSE:Correct reply.'
      })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const turn = events.at(-1)!.conversation.turns[0]
      expect(turn.assistantText).toBe('Correct reply.\n\nFinal-only message.')
      expect(turn.messages.filter(({ role }) => role === 'assistant')).toHaveLength(1)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('starts, resumes, streams, rejects overlap, and interrupts with partial output', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)

    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(first.ok).toBe(true)
      if (!first.ok || !first.conversation) return
      const conversationId = first.conversation.id
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].assistantText).toBe('Hello world')

      const second = service.request({ action: 'send', conversationId, prompt: 'stop' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')
      const overlapping = await service.request({ action: 'send', conversationId, prompt: 'third' })
      expect(overlapping.ok).toBe(true)
      if (overlapping.ok)
        expect(overlapping.conversation.queuedMessages.map((m) => m.prompt)).toEqual(['third'])
      await service.request({ action: 'stop', conversationId })
      await second
      expect(events.at(-1)?.conversation.turns.at(-1)).toMatchObject({
        prompt: 'stop',
        assistantText: 'Partial',
        status: 'interrupted'
      })
      expect(events.at(-1)?.conversation.queuedMessages[0]).toMatchObject({
        prompt: 'third',
        holdReason: 'stopped'
      })

      await service.request({ action: 'send', conversationId, prompt: 'oversized' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'failed')
      const oversized = events.at(-1)?.conversation.turns.at(-1)
      expect(oversized).toMatchObject({
        error: 'Assistant output exceeded the maximum length.',
        status: 'failed'
      })
      expect(oversized?.assistantText).toHaveLength(1_000_000)
      expect(child.running).toBe(true)
      expect((await service.request({ action: 'read', projectId })).ok).toBe(true)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('steers the running Turn with text, a skill and a file, without another Turn', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-steer-'))
    const projectId = crypto.randomUUID()
    await mkdir(join(repository, 'review'))
    await writeFile(join(repository, 'review/SKILL.md'), '# Review')
    const { child, events, service } = await createFixture(repository, projectId)
    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'HOLD' })
      if (!first.ok) throw new Error(first.error)
      const conversationId = first.conversation.id
      const data = Buffer.from('UTC+2').toString('base64')
      const steered = await service.request({
        action: 'send',
        conversationId,
        prompt: '$review Use local time',
        steer: true,
        attachments: [{ name: 'zone.txt', mimeType: 'text/plain', data }]
      })
      if (!steered.ok) throw new Error(steered.error)
      expect(steered.conversation.queuedMessages).toEqual([])
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')

      const { turns } = events.at(-1)!.conversation
      expect(turns).toHaveLength(1)
      expect(turns[0].prompt).toBe('HOLD')
      expect(turns[0].assistantText).toContain('"type":"skill","name":"review"')
      expect(turns[0].assistantText).toMatch(/Attached files:.*zone\.txt/)
      const message = turns[0].messages.findLast(({ role }) => role === 'user')!
      expect(message).toMatchObject({
        content: '$review Use local time',
        attachmentNames: ['zone.txt']
      })
      expect(
        await service.request({
          action: 'readAttachment',
          conversationId,
          turnId: message.id,
          index: 0
        })
      ).toEqual({ ok: true, attachment: { name: 'zone.txt', mimeType: 'text/plain', data } })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test.each([
    ['refuse', 'codex'],
    ['too late', undefined]
  ])('sends a message once as the next Turn after "%s"', async (prompt, steerRefusedBy) => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-steer-refused-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)
    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'HOLD' })
      if (!first.ok) throw new Error(first.error)
      const conversationId = first.conversation.id
      const reply = await service.request({ action: 'send', conversationId, prompt, steer: true })
      expect(reply.ok).toBe(true)
      await waitFor(
        () =>
          events.at(-1)?.conversation.turns.length === 2 &&
          events.at(-1)?.conversation.status === 'completed'
      )
      const { turns, queuedMessages } = events.at(-1)!.conversation
      expect(turns.map((turn) => turn.messages.map(({ content }) => content))).toEqual([
        ['HOLD', 'Hello '],
        [prompt, 'Hello world']
      ])
      expect(queuedMessages).toEqual([])
      const queued = events.flatMap(({ conversation }) => conversation.queuedMessages)
      expect(queued.length).toBeGreaterThan(0)
      expect(queued[0].steerRefusedBy).toBe(steerRefusedBy)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('streams different Conversations concurrently and interrupts both on Agent Runtime loss', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-concurrent-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)

    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'stop' })
      const second = await service.request({ action: 'send', projectId, prompt: 'stop' })
      expect(first.ok && second.ok).toBe(true)
      if (!first.ok || !first.conversation || !second.ok || !second.conversation) return
      expect(first.conversation.id).not.toBe(second.conversation.id)
      await waitFor(
        () =>
          new Set(
            events
              .filter(
                ({ conversation }) =>
                  conversation.turns.at(-1)?.assistantText === 'Partial' &&
                  conversation.status === 'active'
              )
              .map(({ conversation }) => conversation.id)
          ).size === 2
      )

      await child.stop()
      await service.flush()

      for (const conversationId of [first.conversation.id, second.conversation.id]) {
        expect(await service.request({ action: 'read', conversationId })).toMatchObject({
          ok: true,
          conversation: {
            status: 'interrupted',
            turns: [{ assistantText: 'Partial', status: 'interrupted' }]
          }
        })
      }
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('rejects a stale approval callback without adding it to a new Turn', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-stale-callback-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)

    try {
      const created = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')

      await service.request({
        action: 'send',
        conversationId: created.conversation.id,
        prompt: 'stale callback'
      })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      expect(events.at(-1)?.conversation.turns.at(-1)?.activities).toEqual([])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retries connection setup once before execution without creating another Turn', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-safe-retry-'))
    const projectId = crypto.randomUUID()
    const { child, events } = await createFixture(repository, projectId)
    let connections = 0
    const persistence = temporaryPersistence()
    await saveProject(persistence, projectId, repository)
    const service = createConversationService({
      persistence,
      executionDirectory: async () => repository,
      connect: async () => {
        connections++
        if (connections === 1) throw new Error('Temporary connection failure.')
        return { process: child }
      },
      emit: (event) => events.push(event)
    })

    try {
      const reply = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(reply.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(connections).toBe(2)
      expect(events.at(-1)?.conversation.turns).toHaveLength(1)
      expect(events.at(-1)?.conversation.turns[0].assistantText).toBe('Hello world')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('announces a new Conversation under the id its sender chose, and continues it after a failed start', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-id-'))
    const projectId = crypto.randomUUID()
    const newConversationId = crypto.randomUUID()
    const persistence = temporaryPersistence()
    await saveProject(persistence, projectId, repository)
    const events: ConversationEvent[] = []
    const service = createConversationService({
      persistence,
      executionDirectory: async () => repository,
      connect: async () => {
        throw new Error('Provider is down.')
      },
      emit: (event) => events.push(event)
    })
    const send = { action: 'send', prompt: 'immediate' } as const
    try {
      const first = await service.request({ ...send, projectId, newConversationId })
      expect(first.ok).toBe(false)
      expect(events[0].conversation).toMatchObject({ id: newConversationId, status: 'starting' })
      expect((await service.request({ ...send, projectId, newConversationId })).ok).toBe(false)
      expect(events.at(-1)?.conversation.turns).toHaveLength(1)
      expect(
        await service.request({
          action: 'retryTurn',
          conversationId: newConversationId,
          turnId: events[0].conversation.turns[0].id
        })
      ).toMatchObject({ ok: false })
      await service.request({ ...send, conversationId: newConversationId })
      const list = await service.request({ action: 'list', projectId })
      expect(list.ok && list.conversations.map(({ id }) => id)).toEqual([newConversationId])
      expect(events.at(-1)?.conversation.turns).toHaveLength(2)
    } finally {
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retains validated activity and runtime reasoning summaries', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-activity-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)

    try {
      await service.request({ action: 'send', projectId, prompt: 'activity' })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].activities).toMatchObject([
        {
          providerItemId: 'command',
          type: 'command',
          status: 'completed',
          title: 'pnpm test',
          detail: 'passing\n'
        },
        {
          providerItemId: 'change',
          type: 'fileChange',
          status: 'declined',
          title: 'File change',
          detail: 'src/a.ts (update)\n+safe'
        },
        {
          providerItemId: 'reasoning',
          type: 'reasoning',
          status: 'completed',
          title: 'Reasoning summary',
          detail: 'Checked the public seam.'
        },
        {
          providerItemId: 'orphan',
          type: 'tool',
          status: 'inProgress',
          title: 'docs: search'
        },
        {
          type: 'failure',
          status: 'inProgress',
          title: 'Runtime retry',
          detail: 'Retrying connection'
        },
        {
          type: 'failure',
          status: 'failed',
          title: 'Runtime failure',
          detail: 'Tool warning'
        }
      ])
      expect(JSON.stringify(events.at(-1)?.conversation)).not.toContain('hidden')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('allows read-only external calls and declines side effects even when invoked by a skill', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-external-tools-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = await createFixture(repository, projectId)
    await mkdir(join(repository, 'review'))
    await writeFile(join(repository, 'review/SKILL.md'), '# Review')

    try {
      const sent = await service.request({
        action: 'send',
        projectId,
        prompt: '$review external tools'
      })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].activities).toMatchObject([
        {
          providerItemId: 'read-call',
          type: 'tool',
          status: 'completed',
          title: 'docs: search',
          detail: '{\n  "query": "policy"\n}\nSearching\n{\n  "content": "Found"\n}'
        },
        {
          providerItemId: 'app-approval',
          type: 'userInput',
          status: 'declined',
          title: 'External tool request declined'
        },
        {
          providerItemId: 'mcp-approval',
          type: 'userInput',
          status: 'declined',
          title: 'External tool input declined',
          detail: 'Approve mutation'
        },
        {
          providerItemId: 'mcp-elicitation',
          type: 'userInput',
          status: 'declined',
          title: 'External tool input declined',
          detail: 'Choose topic'
        }
      ])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('persists history and restores projections, cursors, and deletion rules', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId)
    const savedService = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence
    })

    try {
      expect((await savedService.load()).ok).toBe(true)
      const sent = await savedService.request({
        action: 'send',
        projectId,
        prompt: 'immediate',
        attachments: [{ name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }]
      })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      const conversationId = sent.conversation.id
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      await savedService.request({ action: 'rename', conversationId, title: 'Renamed' })

      const restartedEvents: ConversationEvent[] = []
      const restarted = createConversationService({
        executionDirectory: async () => repository,
        connect: async () => ({ process: child }),
        emit: (event) => restartedEvents.push(event),
        persistence
      })
      expect((await restarted.load()).ok).toBe(true)
      const restored = await restarted.request({ action: 'read', conversationId })
      expect(restored).toMatchObject({
        ok: true,
        conversation: {
          id: conversationId,
          title: 'Renamed',
          provider: { threadId: 'provider-thread', turnId: 'provider-turn-1' },
          turns: [
            {
              prompt: 'immediate',
              attachmentNames: ['diagram.png'],
              assistantText: 'Hello world',
              status: 'completed',
              messages: [
                { role: 'user', content: 'immediate' },
                { role: 'assistant', content: 'Hello world' }
              ]
            }
          ]
        }
      })
      const turnId = restored.ok ? restored.conversation?.turns[0]?.id : undefined
      expect(turnId).toBeDefined()
      if (!turnId) return
      expect(
        await restarted.request({ action: 'readAttachment', conversationId, turnId, index: 0 })
      ).toMatchObject({
        ok: true,
        attachment: { name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }
      })

      const second = await restarted.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(second.ok).toBe(true)
      if (!second.ok || !second.conversation) return
      await waitFor(
        () =>
          restartedEvents.at(-1)?.conversation.id === second.conversation?.id &&
          restartedEvents.at(-1)?.conversation.status === 'completed'
      )
      const history = await restarted.request({ action: 'list', projectId })
      expect(history.ok && history.conversations?.map(({ id }) => id)).toEqual([
        second.conversation.id,
        conversationId
      ])
      expect(
        await restarted.request({ action: 'delete', conversationId: second.conversation.id })
      ).toEqual({ ok: true })
      const activeSend = restarted.request({
        action: 'send',
        conversationId,
        prompt: 'stop'
      })
      await waitFor(
        () => restartedEvents.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial'
      )
      expect(await restarted.request({ action: 'delete', conversationId })).toEqual({
        ok: false,
        error: 'Active Conversations cannot be deleted.'
      })
      await restarted.request({ action: 'stop', conversationId })
      await activeSend
      expect(await restarted.request({ action: 'delete', conversationId })).toEqual({ ok: true })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('archives and restores without changing the last activity, and a new Turn restores', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-archive-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-archive-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId)
    const createService = (): ConversationService =>
      createConversationService({
        executionDirectory: async () => repository,
        connect: async () => ({ process: child }),
        emit: (event) => events.push(event),
        persistence
      })
    const service = createService()
    try {
      const sent = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      if (!sent.ok) throw new Error(sent.error)
      const conversationId = sent.conversation.id
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      await service.settled(conversationId)
      const summary = async (from = service): Promise<ConversationSummary> => {
        const listed = await from.request({ action: 'list', projectId })
        if (!listed.ok) throw new Error(listed.error)
        return listed.conversations[0]
      }
      const before = await summary()
      expect(before.archivedAt).toBeUndefined()

      expect((await service.request({ action: 'archive', conversationId })).ok).toBe(true)
      const archived = await summary()
      expect(archived).toEqual({ ...before, archivedAt: expect.any(String) })
      expect(events.at(-1)?.conversation.archivedAt).toBe(archived.archivedAt)

      const restarted = createService()
      expect((await restarted.load()).ok).toBe(true)
      expect(await summary(restarted)).toEqual(archived)
      expect(
        await restarted.request({ action: 'search', query: 'immediate', fuzzy: false })
      ).toMatchObject({ ok: true, matches: [{ id: conversationId }] })

      expect((await service.request({ action: 'restore', conversationId })).ok).toBe(true)
      expect(await summary()).toEqual(before)

      await service.request({ action: 'archive', conversationId })
      expect(
        await service.request({
          action: 'send',
          conversationId,
          prompt: 'immediate',
          branch: 'missing-branch'
        })
      ).toMatchObject({ ok: false })
      expect((await summary()).archivedAt).toEqual(expect.any(String))

      const active = service.request({ action: 'send', conversationId, prompt: 'stop' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')
      expect((await summary()).archivedAt).toBeUndefined()
      expect(await service.request({ action: 'archive', conversationId })).toEqual({
        ok: false,
        error: 'An agent is working in this Conversation.'
      })
      await service.request({ action: 'stop', conversationId })
      await active
      expect((await service.request({ action: 'archive', conversationId })).ok).toBe(true)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('refuses to archive a Conversation that waits for permission or belongs to an Idea', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-archive-refusal-'))
    const git = (...args: string[]): Promise<unknown> =>
      executeFile('git', args, { cwd: repository })
    await git('init')
    await git('config', 'user.email', 'test@example.com')
    await git('config', 'user.name', 'Test')
    await git('commit', '--allow-empty', '-m', 'Initial commit')
    const projectId = crypto.randomUUID()
    const persistence = temporaryPersistence()
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId, {
      ...process.env,
      GOVERNED_WORKSPACE: repository
    })
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence
    })
    try {
      const sending = service.request({
        action: 'send',
        projectId,
        prompt: 'SUPERVISED ask',
        permission: 'alwaysAsk'
      })
      await waitFor(
        () => events.at(-1)?.conversation.turns.at(-1)?.activities.at(-1)?.status === 'pending'
      )
      const { id: conversationId } = events.at(-1)!.conversation
      expect(await service.request({ action: 'archive', conversationId })).toEqual({
        ok: false,
        error: 'A request in this Conversation waits for your answer.'
      })
      await service.request({ action: 'stop', conversationId })
      await sending

      const discussion = service.newDiscussion('Idea discussion')
      const saved = await persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          conversations: [...state.conversations, discussion],
          ideas: [
            {
              id: crypto.randomUUID(),
              title: 'Idea',
              objective: 'Discuss',
              projectId: null,
              archived: false,
              conversationIds: [discussion.id],
              findings: [],
              questions: [],
              revisions: [],
              createdAt: discussion.createdAt,
              updatedAt: discussion.updatedAt
            }
          ]
        }
      }))
      expect(saved.ok).toBe(true)
      await service.open(discussion)
      expect(await service.request({ action: 'archive', conversationId: discussion.id })).toEqual({
        ok: false,
        error: 'Archive the Idea instead. Its Conversations follow it.'
      })
    } finally {
      await service.flush()
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('recovers an active persisted turn as interrupted with its provider cursor', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-recovery-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-recovery-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId)
    const savedService = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence
    })

    try {
      await savedService.load()
      const created = await savedService.request({ action: 'send', projectId, prompt: 'stop' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')

      const restarted = createConversationService({
        executionDirectory: async () => repository,
        connect: async () => ({ process: child }),
        persistence
      })
      expect((await restarted.load()).ok).toBe(true)
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          provider: { threadId: 'provider-thread', turnId: 'provider-turn-1' },
          status: 'interrupted',
          error: null,
          turns: [{ status: 'interrupted', endedBy: 'crash' }]
        }
      })

      await savedService.request({ action: 'stop', conversationId: created.conversation.id })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('flushes partial output and interrupted state after Agent Runtime shutdown', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-shutdown-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-shutdown-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await saveProject(persistence, projectId, repository)
    const { child, events } = await createFixture(repository, projectId)
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence
    })

    try {
      await service.load()
      const created = await service.request({ action: 'send', projectId, prompt: 'stop' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')

      await child.stop()
      await service.flush()

      const restarted = createConversationService({
        executionDirectory: async () => repository,
        connect: async () => ({ process: child }),
        persistence
      })
      await restarted.load()
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          status: 'interrupted',
          turns: [{ assistantText: 'Partial', status: 'interrupted' }]
        }
      })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('rejects renderer authority and malformed provider messages', async () => {
    const projectId = crypto.randomUUID()
    expect(
      conversationRequestSchema.safeParse({ action: 'send', projectId, prompt: 'x', cwd: tmpdir() })
        .success
    ).toBe(false)
    expect(
      conversationRequestSchema.safeParse({
        action: 'send',
        projectId,
        prompt: 'x',
        sandbox: 'workspace-write'
      }).success
    ).toBe(false)
    expect(conversationRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success).toBe(
      false
    )
    expect(conversationRequestSchema.safeParse({ action: 'new', projectId }).success).toBe(false)

    const repository = await mkdtemp(join(tmpdir(), 'cubit-malformed-'))
    const { child, events, service } = await createFixture(repository, projectId)
    try {
      await service.request({ action: 'send', projectId, prompt: 'malformed' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'interrupted')
      expect(child.running).toBe(false)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
})

test('long command titles cannot poison conversation state, stopping or shutdown', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-long-command-'))
  const projectId = crypto.randomUUID()
  const { child, service, events } = await createFixture(repository, projectId)
  try {
    const started = await service.request({
      action: 'send',
      projectId,
      prompt: 'long command HOLD'
    })
    if (!started.ok || !started.conversation) throw new Error('Conversation did not start.')
    const conversationId = started.conversation.id
    await waitFor(() => events.at(-1)?.conversation.turns[0].activities[0]?.status === 'completed')
    expect(events.at(-1)?.conversation.turns[0].activities[0].title).toHaveLength(500)
    const stopped = await service.request({ action: 'stop', conversationId })
    expect(stopped.ok && stopped.conversation?.status).toBe('interrupted')
    expect(
      (await service.request({ action: 'send', conversationId, prompt: 'long command' })).ok
    ).toBe(true)
    await waitFor(() => events.at(-1)?.conversation.status === 'completed')
    expect(events.at(-1)?.conversation.turns.at(-1)?.assistantText).toBe(
      'What should the initial tab be called?'
    )
    await service.flush()
    expect(child.running).toBe(true)
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('the agent can read attached files in later Turns until the Conversation is deleted', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-lasting-files-'))
  const userData = await mkdtemp(join(tmpdir(), 'cubit-lasting-files-state-'))
  const projectId = crypto.randomUUID()
  const persistence = new PersistenceService(userData)
  await saveProject(persistence, projectId, repository)
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => {
      if (threadId === 'thread-1') throw new Error('Thread not found')
      return { id: threadId ?? (runtime.openCalls.length === 1 ? 'thread-1' : 'thread-2') }
    }
  })
  const start = async (): Promise<ConversationService> => {
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: runtime.process }),
      persistence
    })
    expect((await service.load()).ok).toBe(true)
    return service
  }
  const send = async (
    service: ConversationService,
    message: object
  ): Promise<{ id: string; turnId: string }> => {
    const reply = await service.request({ action: 'send', permission: 'restricted', ...message })
    if (!reply.ok || !reply.conversation) throw new Error('Conversation did not start.')
    return { id: reply.conversation.id, turnId: reply.conversation.turns.at(-1)!.id }
  }
  const textOf = (call: number): string =>
    runtime.startCalls[call].input.flatMap((part) => (part.type === 'text' ? part.text : [])).join()
  try {
    const service = await start()
    const { id: conversationId, turnId } = await send(service, {
      projectId,
      prompt: 'Find the first error',
      attachments: [
        { name: 'startup.log', mimeType: 'text/plain', data: btoa('first error') },
        { name: 'screen.png', mimeType: 'image/png', data: 'YQ==' }
      ]
    })
    const [log, image] = [...runtime.startCalls[0].readableFiles!]
    expect(log).toBe(join(userData, 'attachments', conversationId, turnId, '0-startup.log'))
    expect(textOf(0)).toBe(`Find the first error\n\nAttached files:\n${log}\n${image}`)
    expect(runtime.startCalls[0].input[1]).toEqual({
      type: 'image',
      url: 'data:image/png;base64,YQ=='
    })
    completeCurrentTurn(runtime, 'thread-1', 'turn-1')
    await waitFor(async () => {
      const read = await service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.status === 'completed'
    })
    await service.flush()

    const restarted = await start()
    await send(restarted, { conversationId, prompt: 'What is on line 200?' })
    expect(runtime.startCalls[1].readableFiles).toEqual([log, image])
    expect(await readFile(log, 'utf8')).toBe('first error')
    expect(textOf(1)).toContain(
      JSON.stringify([
        { name: 'startup.log', path: log },
        { name: 'screen.png', path: image }
      ])
    )
    expect(
      await restarted.request({ action: 'readAttachment', conversationId, turnId, index: 0 })
    ).toMatchObject({ ok: true, attachment: { name: 'startup.log', data: btoa('first error') } })
    completeCurrentTurn(runtime, 'thread-2', 'turn-2')
    await waitFor(async () => {
      const read = await restarted.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.status === 'completed'
    })

    await send(restarted, { projectId, prompt: 'Another Conversation' })
    expect(runtime.startCalls[2].readableFiles).toEqual([])
    expect((await restarted.request({ action: 'delete', conversationId })).ok).toBe(true)
    expect(existsSync(join(userData, 'attachments', conversationId))).toBe(false)
  } finally {
    await rm(repository, { recursive: true, force: true })
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a failed terminal save still releases completion waiters', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-terminal-save-'))
  const { child } = await createFixture(repository)
  const conversation = new RuntimeConversation(crypto.randomUUID(), (state) => {
    if (state.status === 'completed') throw new Error('Disk unavailable.')
  })
  const connect = async (): Promise<{ process: typeof child }> => ({ process: child })
  try {
    await conversation
      .send({ prompt: 'long command', cwd: repository, connect, permission: 'restricted' })
      .catch(() => undefined)
    expect(
      await Promise.race([
        conversation.whenFinished().then(() => true),
        delay(500).then(() => false)
      ])
    ).toBe(true)
    await conversation.send({ prompt: 'stop', cwd: repository, connect, permission: 'restricted' })
    await conversation.stop()
    expect(conversation.projection().status).toBe('interrupted')
    await conversation.flush()
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('deleting a Work Item removes its bound conversation and attachments without affecting other conversations', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-delete-bound-'))
  const userData = await mkdtemp(join(tmpdir(), 'cubit-delete-bound-state-'))
  const persistence = new PersistenceService(userData)
  const projects = new ProjectService(persistence)
  const { child, events } = await createFixture(repository)
  const projectId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const planning = planningConversation({ id: workItemId, projectId, name: 'Planning item' })
  const target = { providerId: 'codex', modelId: 'test-model', effort: null } as const
  const conversations = createConversationService({
    executionDirectory: async () => repository,
    connect: async () => ({ process: child }),
    emit: (event) => events.push(event),
    persistence,
    targets: () => [{ ...target, name: 'Test model', efforts: null, defaultEffort: null }]
  })
  projects.connect({ workItemDeleted: (id) => conversations.workItemDeleted(id) })
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'Project',
          description: '',
          color: 'theme',
          repositoryLocation: repository,
          checks: []
        }
      ],
      workItems: [
        workItemSchema.parse({
          id: workItemId,
          projectId,
          name: 'Planning item',
          description: 'Plan this.',
          assistanceMode: true,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
          ]
        })
      ],
      conversations: [planning]
    }
  }))
  const record = (entry: WorkItemTimelineEntryInput): Promise<unknown> =>
    persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          timeline: [...item.timeline, createWorkItemTimelineEntry(entry)]
        }))
      }
    }))
  try {
    expect((await conversations.load()).ok).toBe(true)
    await record({
      type: 'planning_requested',
      description: 'Requested.',
      payload: { estimateTarget: target, planningTarget: target }
    })
    const conversationId = planning.id
    expect(await projects.request({ action: 'deleteWorkItem', workItemId })).toMatchObject({
      ok: false
    })
    await record({
      type: 'planning_started',
      description: 'Estimated.',
      payload: {
        difficulty: 'easy',
        rationale: 'Small change.',
        modelCategory: 'balanced',
        reasoningEffort: 'low',
        uncertainty: 'low',
        missingContext: '',
        executionLimits: { wallClockMinutes: 30 }
      }
    })
    expect(
      (await conversations.request({ action: 'send', conversationId, prompt: 'stop' })).ok
    ).toBe(true)
    expect(await projects.request({ action: 'deleteWorkItem', workItemId })).toMatchObject({
      ok: false
    })
    expect((await conversations.request({ action: 'stop', conversationId })).ok).toBe(true)
    const unrelated = await conversations.request({
      action: 'send',
      projectId,
      prompt: 'immediate'
    })
    if (!unrelated.ok || !unrelated.conversation)
      throw new Error('Unrelated conversation did not start.')
    await waitFor(() => events.at(-1)?.conversation.status === 'completed')
    await persistence.saveAttachments(conversationId, crypto.randomUUID(), [
      { name: 'note.txt', mimeType: 'text/plain', data: 'YQ==' }
    ])
    const beforeDeletion = await persistence.load()
    if (!beforeDeletion.ok) throw new Error('State could not be read.')
    const orphan = beforeDeletion.value.conversations.find(({ id }) => id === conversationId)!
    expect((await projects.request({ action: 'deleteWorkItem', workItemId })).ok).toBe(true)
    expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
      ok: true,
      conversation: null
    })
    const listed = await conversations.request({ action: 'list', projectId })
    expect(listed.ok && listed.conversations?.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
    const saved = await persistence.load()
    expect(saved.ok && saved.value.conversations.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
    expect(saved.ok && saved.value.workItems).toEqual([])
    await waitFor(() => !existsSync(join(userData, 'attachments', conversationId)))
    expect(
      await conversations.request({ action: 'send', conversationId, prompt: 'Do not resurrect' })
    ).toMatchObject({ ok: false, error: 'Conversation was not found.' })
    await persistence.update((state) => ({
      ok: true,
      value: { ...state, conversations: [...state.conversations, orphan] }
    }))
    expect((await conversations.load()).ok).toBe(true)
    expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
      ok: true,
      conversation: null
    })
    const repaired = await persistence.load()
    expect(repaired.ok && repaired.value.conversations.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
  } finally {
    await child.stop()
    await conversations.flush()
    await rm(repository, { recursive: true, force: true })
    await rm(userData, { recursive: true, force: true })
  }
})

describe('conversational planning', () => {
  test('preset switching hydrates the native plugin, persists defaults, and rejects stale edits', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-preset-switch-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-preset-switch-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    for (const name of [
      'brainstorming',
      'writing-plans',
      'executing-plans',
      'requesting-code-review',
      'test-driven-development',
      'verification-before-completion'
    ]) {
      await mkdir(join(repository, name))
      await writeFile(join(repository, name, 'SKILL.md'), '# Native Superpowers method')
      if (name === 'brainstorming') {
        await writeFile(join(repository, name, 'builder-check-prompt.md'), '# Builder check')
        await writeFile(join(repository, name, 'visual-companion.md'), '# Visual companion')
      }
    }
    const { child } = await createFixture(repository, undefined, {
      ...process.env,
      SUPERPOWERS: '1',
      DELEGATION_ENABLED: '1'
    })
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      persistence
    })
    try {
      await persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          projects: [
            {
              id: projectId,
              name: 'Project',
              description: '',
              color: 'theme',
              repositoryLocation: repository,
              checks: [],
              commitInstructions: ''
            }
          ]
        }
      }))
      const selected = await service.request({
        action: 'selectPreset',
        projectId,
        name: 'Superpowers',
        revision: 0
      })
      expect(selected.ok && selected.preset).toMatchObject({ name: 'Superpowers', revision: 1 })
      if (!selected.ok) throw new Error(selected.error)
      expect(Object.keys(selected.preset!.selections)).toHaveLength(6)
      for (const skill of Object.values(selected.preset!.selections)) {
        expect(
          selected.compatibility!.find((entry) => entry.skill.id === skill.id)?.errors
        ).toEqual([])
      }
      const stale = await service.request({
        action: 'selectPreset',
        projectId,
        name: 'Matt',
        revision: 0
      })
      expect(stale).toMatchObject({ ok: false, error: expect.stringMatching(/Preset changed/) })
      const reloaded = await service.request({ action: 'readPreset', projectId })
      expect(reloaded.ok && reloaded.preset).toMatchObject({ name: 'Superpowers', revision: 1 })
      const switched = await service.request({
        action: 'selectPreset',
        projectId,
        name: 'Matt',
        revision: 1
      })
      expect(switched.ok && switched.preset).toMatchObject({ name: 'Matt', revision: 2 })
      expect(selected.ok && selected.preset).toMatchObject({ name: 'Superpowers', revision: 1 })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('inspects compatible replacements, pins automatic Planning before estimation, and rejects changed methods', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-preset-planning-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-preset-state-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const target = { providerId: 'codex', modelId: 'planning-model', effort: null } as const
    const persistence = new PersistenceService(userData)
    for (const name of ['review', 'personal-review']) {
      await mkdir(join(repository, name))
      await writeFile(join(repository, name, 'SKILL.md'), '# Proposed plan')
      await writeFile(
        join(repository, name, 'cubit-skill.json'),
        JSON.stringify({ slots: ['planning'] })
      )
    }
    const { child } = await createFixture(repository, undefined, {
      ...process.env,
      DUPLICATE_SKILLS: '1'
    })
    const events: ConversationEvent[] = []
    let releaseEstimate!: () => void
    let estimating = false
    const gate = new Promise<void>((resolve) => {
      releaseEstimate = resolve
    })
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence,
      targets: () => [{ ...target, name: 'Planner', efforts: null, defaultEffort: null }],
      defaultTarget: () => target,
      estimateDifficulty: async () => {
        estimating = true
        await gate
        return {
          difficulty: 'easy',
          rationale: 'Scoped.',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 30 }
        }
      }
    })
    try {
      expect(
        (
          await persistence.update((state) => ({
            ok: true,
            value: {
              ...state,
              projects: [
                {
                  id: projectId,
                  name: 'Project',
                  description: '',
                  color: 'theme',
                  repositoryLocation: repository,
                  checks: [],
                  commitInstructions: ''
                }
              ],
              workItems: [
                workItemSchema.parse({
                  id: workItemId,
                  projectId,
                  name: 'Plan',
                  description: 'Plan this task.',
                  assistanceMode: true,
                  ordering: 0,
                  timeline: [
                    createWorkItemTimelineEntry({
                      type: 'work_item_created',
                      description: 'Created.'
                    })
                  ]
                })
              ]
            }
          }))
        ).ok
      ).toBe(true)
      const listed = await service.request({ action: 'readPreset', projectId })
      if (!listed.ok) throw new Error(listed.error)
      expect(listed.presetConfigured).toBe(false)
      expect(listed.compatibility).toHaveLength(2)
      expect(listed.compatibility?.map(({ slots }) => slots)).toEqual([['planning'], ['planning']])
      const first = listed.compatibility![0].skill
      const second = listed.compatibility![1].skill
      expect(
        await service.request({
          action: 'selectPresetSkill',
          projectId,
          slot: 'implementation',
          skillId: first.id,
          revision: 0
        })
      ).toMatchObject({ ok: false, error: 'Selected skill has no compatible slot contract.' })
      const selected = await service.request({
        action: 'selectPresetSkill',
        projectId,
        slot: 'planning',
        skillId: first.id,
        revision: 0
      })
      expect(selected.ok && selected.preset?.revision).toBe(1)
      const started = await service.request({
        action: 'startPlanning',
        workItemId,
        estimateTarget: target,
        planningTarget: target
      })
      if (!started.ok || !started.conversation) throw new Error('Planning did not start.')
      await waitFor(() => estimating)
      expect(
        (
          await service.request({
            action: 'selectPresetSkill',
            projectId,
            slot: 'planning',
            skillId: second.id,
            revision: 1
          })
        ).ok
      ).toBe(true)
      expect(
        await service.request({
          action: 'selectPresetSkill',
          projectId,
          slot: 'planning',
          skillId: first.id,
          revision: 1
        })
      ).toMatchObject({ ok: false, error: 'Preset changed. Reload before editing.' })
      releaseEstimate()
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const method = events.at(-1)!.conversation.turns[0].method!
      expect(method).toMatchObject({
        slot: 'planning',
        presetRevision: 1,
        dispatched: [first.id],
        selected: [expect.objectContaining({ id: first.id })]
      })
      const conversationId = started.conversation.id
      await writeFile(join(repository, 'review/SKILL.md'), '# Changed instructions')
      expect(
        await service.request({ action: 'send', conversationId, prompt: 'Continue planning' })
      ).toEqual({ ok: false, error: expect.stringContaining('changed') })
      const state = await persistence.load()
      expect(state.ok && state.value.conversations[0].turns[0].method).toEqual(method)
      await rm(join(repository, 'review/SKILL.md'))
      expect(
        await service.request({ action: 'send', conversationId, prompt: 'Continue planning' })
      ).toEqual({ ok: false, error: expect.stringContaining('unavailable') })
      expect(events.at(-1)!.conversation.turns).toHaveLength(1)
      expect((await service.request({ action: 'restartMethod', conversationId })).ok).toBe(true)
      await waitFor(
        () =>
          events.at(-1)?.conversation.turns.length === 2 &&
          events.at(-1)?.conversation.status === 'completed'
      )
      expect(events.at(-1)!.conversation.turns[0].method).toEqual(method)
      expect(events.at(-1)!.conversation.turns[1].method).toMatchObject({
        presetRevision: 2,
        inputs: [second.id],
        dispatched: [second.id]
      })
    } finally {
      releaseEstimate?.()
      await service.flush()
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('starts explicitly, estimates before conversation, and extracts an implementation proposal', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-planning-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-planning-state-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const target = { providerId: 'codex', modelId: 'planning-model', effort: 'high' } as const
    const estimateTarget = { ...target, modelId: 'estimate-model', effort: 'low' }
    const persistence = new PersistenceService(userData)
    const { child, events } = await createFixture(repository)
    let releaseEstimate!: () => void
    const estimateGate = new Promise<void>((resolve) => {
      releaseEstimate = resolve
    })
    const planning = planningConversation({ id: workItemId, projectId, name: 'Plan this' })
    let estimates = 0
    let claimed: string | null = null
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: [
          {
            id: projectId,
            name: 'Project',
            description: '',
            color: 'theme',
            repositoryLocation: repository,
            checks: []
          }
        ],
        workItems: [
          workItemSchema.parse({
            id: workItemId,
            projectId,
            name: 'Plan this',
            description: 'Clarify and plan this task.',
            assistanceMode: true,
            ordering: 0,
            timeline: [
              createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
            ]
          })
        ],
        conversations: [planning]
      }
    }))
    const service = createConversationService({
      executionDirectory: async () => repository,
      connect: async () => ({ process: child }),
      emit: (event) => events.push(event),
      persistence,
      targets: () => [
        { ...target, name: 'Planning model', efforts: ['high', 'low'], defaultEffort: 'high' },
        {
          ...estimateTarget,
          name: 'Estimate model',
          efforts: ['high', 'low'],
          defaultEffort: 'low'
        }
      ],
      defaultTarget: () => target,
      claimRun: (id) => {
        if (claimed) throw new Error('An Agent Run is already active.')
        claimed = id
      },
      releaseRun: (id) => {
        if (claimed === id) claimed = null
      },
      estimateDifficulty: async (input, signal) => {
        estimates++
        expect(input.target).toEqual(estimateTarget)
        await estimateGate
        signal.throwIfAborted()
        return {
          difficulty: 'easy',
          rationale: 'Small scoped change.',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 30 }
        }
      }
    })
    const readState = async (): Promise<ReturnType<typeof workItemSchema.parse>> => {
      const state = await persistence.load()
      if (!state.ok) throw new Error(state.error.message)
      return state.value.workItems[0]
    }
    try {
      await service.load()
      expect(
        await service.request({
          action: 'send',
          conversationId: planning.id,
          prompt: 'Start implicitly'
        })
      ).toMatchObject({
        ok: false,
        error: 'Start planning from the Work Item to generate a difficulty estimate.'
      })
      expect(estimates).toBe(0)
      expect((await readState()).timeline.map(({ type }) => type)).toEqual(['work_item_created'])
      expect(
        await service.request({
          action: 'startPlanning',
          workItemId,
          estimateTarget: { ...estimateTarget, effort: 'invalid' },
          planningTarget: target
        })
      ).toMatchObject({ ok: false, error: 'Choose a supported reasoning effort.' })
      expect(estimates).toBe(0)
      const started = await service.request({
        action: 'startPlanning',
        workItemId,
        estimateTarget,
        planningTarget: target
      })
      if (!started.ok || !started.conversation) throw new Error('Planning did not start.')
      const conversationId = started.conversation.id
      await waitFor(() => estimates === 1)
      expect(isPlanningEstimatePending(await readState())).toBe(true)
      expect(started.conversation.turns).toHaveLength(0)
      expect(
        await service.request({
          action: 'startPlanning',
          workItemId,
          estimateTarget,
          planningTarget: target
        })
      ).toMatchObject({ ok: false, error: 'Planning is already starting.' })
      releaseEstimate()
      await waitFor(() => events.at(-1)?.conversation.status === 'completed' && claimed === null)
      const initial = events.at(-1)!.conversation
      expect(initial.turns[0].promptOrigin).toBe('injected')
      expect(initial.turns[0].prompt).toContain('Clarify and plan this task.')
      expect(initial.target).toEqual(target)
      expect((await readState()).timeline.map(({ type }) => type)).toEqual([
        'work_item_created',
        'planning_requested',
        'planning_started'
      ])
      expect(getPlanningProposal(initial, await readState())).toBeNull()
      expect(
        (await service.request({ action: 'send', conversationId, prompt: 'long command HOLD' })).ok
      ).toBe(true)
      await waitFor(
        () => events.at(-1)?.conversation.turns.at(-1)?.activities[0]?.status === 'completed'
      )
      const interrupted = await service.request({ action: 'stop', conversationId })
      expect(interrupted.ok && interrupted.conversation?.status).toBe('interrupted')
      expect((await readState()).timeline.at(-1)?.type).toBe('planning_failed')
      expect(estimates).toBe(1)
      const plan = implementationPlanSections
        .map((heading) => `## ${heading}\n\nConcrete ${heading} content.`)
        .join('\n\n')
      const sendPlan = async (
        content: string,
        confirmation = 'I have created the implementation plan.',
        finalized = false
      ): Promise<string> => {
        const before = events.at(-1)!.conversation.turns.length
        const sent = await service.request({
          action: 'send',
          conversationId,
          prompt: `${finalized ? 'FINAL_PLAN_RESPONSE' : 'PLAN_RESPONSE'}:${confirmation ? confirmation + '\n\n' : ''}${content}`,
          permission: 'allowAll'
        })
        expect(sent.ok).toBe(true)
        await waitFor(
          () =>
            events.at(-1)!.conversation.turns.length > before &&
            events.at(-1)?.conversation.status === 'completed'
        )
        const turn = events.at(-1)!.conversation.turns.at(-1)!
        expect(turn.implementationPlan).toBe(content)
        expect(turn.assistantText).toBe(confirmation || 'Implementation plan created.')
        expect(turn.messages.find(({ role }) => role === 'assistant')?.content).not.toContain(
          '## Scope'
        )
        const persisted = await persistence.load()
        expect(
          persisted.ok && persisted.value.conversations[0].turns.at(-1)?.implementationPlan
        ).toBe(content)
        return turn.id
      }
      await sendPlan(plan, 'I have updated the implementation plan.', true)
      const proposalId = await sendPlan(plan, '')
      expect(estimates).toBe(1)
      expect(
        await service.request({ action: 'acceptPlan', conversationId, proposalId: 'stale' })
      ).toMatchObject({
        ok: false,
        error: 'The plan proposal changed. Review the current proposal.'
      })
      expect(getPlanningProposal(events.at(-1)!.conversation, await readState())).toMatchObject({
        id: proposalId,
        content: plan
      })
      for (const content of [
        '# Native implementation plan\n\nApply the chosen red accents.',
        plan
      ]) {
        const before = events.at(-1)!.conversation.turns.length
        expect(
          (
            await service.request({
              action: 'send',
              conversationId,
              prompt: `NATIVE_PLAN:${content}`
            })
          ).ok
        ).toBe(true)
        await waitFor(
          () =>
            events.at(-1)!.conversation.turns.length > before &&
            events.at(-1)?.conversation.status === 'completed'
        )
        const turn = events.at(-1)!.conversation.turns.at(-1)!
        expect(turn.assistantText).toBe('Implementation plan created.')
        expect(getPlanningProposal(events.at(-1)!.conversation, await readState())).toEqual({
          id: turn.id,
          content
        })
        const persisted = await persistence.load()
        expect(
          persisted.ok && persisted.value.conversations[0].turns.at(-1)?.implementationPlan
        ).toBe(content)
      }
      for (const content of ['   ', 'OVERSIZED']) {
        const before = events.at(-1)!.conversation.turns.length
        expect(
          (
            await service.request({
              action: 'send',
              conversationId,
              prompt: `NATIVE_PLAN:${content}`
            })
          ).ok
        ).toBe(true)
        await waitFor(
          () =>
            events.at(-1)!.conversation.turns.length > before &&
            events.at(-1)?.conversation.status === 'failed'
        )
        const turn = events.at(-1)!.conversation.turns.at(-1)!
        expect(turn.implementationPlan).toBeUndefined()
        expect(turn.error).toContain('generate the plan again')
      }
      expect((await readState()).implementationRuns).toEqual([])
    } finally {
      releaseEstimate()
      await service.flush()
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })
})

test('planning cancellation, estimate errors and restart recovery never start the conversation automatically', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'cubit-planning-interruption-'))
  const projectId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const target = { providerId: 'codex', modelId: 'planner', effort: null } as const
  const persistence = new PersistenceService(userData)
  const events: ConversationEvent[] = []
  let estimates = 0
  let connections = 0
  let released = 0
  let retryChild: CodexProcess | undefined
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'Project',
          description: '',
          color: 'theme',
          repositoryLocation: process.cwd(),
          checks: []
        }
      ],
      workItems: [
        workItemSchema.parse({
          id: workItemId,
          projectId,
          name: 'Work',
          description: '',
          assistanceMode: true,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
          ]
        })
      ]
    }
  }))
  const service = createConversationService({
    executionDirectory: async () => process.cwd(),
    connect: async () => {
      connections++
      if (retryChild) return { process: retryChild }
      throw new Error('Must not connect.')
    },
    emit: (event) => events.push(event),
    persistence,
    targets: () => [{ ...target, name: 'Planner', efforts: null, defaultEffort: null }],
    defaultTarget: () => target,
    releaseRun: () => {
      released++
    },
    estimateDifficulty: async (_input, signal) => {
      estimates++
      if (estimates === 3)
        return {
          difficulty: 'easy',
          rationale: 'Scoped change.',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 30 }
        }
      if (estimates > 1) throw new UserFacingError('Estimate provider unavailable.')
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true })
      )
      throw new Error('Cancelled')
    }
  })
  const item = async (): Promise<ReturnType<typeof workItemSchema.parse>> => {
    const state = await persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return state.value.workItems[0]
  }
  try {
    await service.load()
    const reply = await service.request({
      action: 'startPlanning',
      workItemId,
      estimateTarget: target,
      planningTarget: target
    })
    if (!reply.ok || !reply.conversation) throw new Error('Planning did not start.')
    await waitFor(() => estimates === 1)
    expect(
      (await service.request({ action: 'stop', conversationId: reply.conversation.id })).ok
    ).toBe(true)
    await waitFor(() => released === 1)
    expect(isPlanningEstimatePending(await item())).toBe(false)
    expect((await item()).timeline.at(-1)).toMatchObject({
      type: 'planning_failed',
      payload: { message: 'Planning was cancelled.' }
    })
    expect(
      (
        await service.request({
          action: 'startPlanning',
          workItemId,
          estimateTarget: target,
          planningTarget: target
        })
      ).ok
    ).toBe(true)
    await waitFor(() => released === 2)
    expect((await item()).timeline.at(-1)).toMatchObject({
      type: 'planning_failed',
      payload: { message: 'Estimate provider unavailable.' }
    })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((workItem) => ({
          ...workItem,
          timeline: [
            ...workItem.timeline,
            createWorkItemTimelineEntry({
              type: 'planning_requested',
              description: 'Requested before restart.',
              payload: { estimateTarget: target, planningTarget: target }
            })
          ]
        }))
      }
    }))
    await service.load()
    expect(isPlanningEstimatePending(await item())).toBe(false)
    expect((await item()).timeline.at(-1)?.type).toBe('planning_failed')
    expect(estimates).toBe(2)
    expect(connections).toBe(0)
    expect(getWorkItemLifecycle((await item()).timeline)).toBe('planning')
    retryChild = (await createFixture(process.cwd())).child
    const previous = (await item()).timeline.findLast(
      (entry) => entry.type === 'planning_requested'
    )!
    expect(
      (await service.request({ action: 'startPlanning', workItemId, ...previous.payload })).ok
    ).toBe(true)
    expect(isPlanningEstimatePending(await item())).toBe(true)
    await waitFor(() => released === 3)
    expect(estimates).toBe(3)
    expect(connections).toBe(1)
    expect((await item()).timeline.at(-1)?.type).toBe('planning_started')
    expect(events.at(-1)?.conversation.status).toBe('completed')
  } finally {
    await service.flush()
    await retryChild?.stop()
    await rm(userData, { recursive: true, force: true })
  }
})
