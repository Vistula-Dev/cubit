import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { type AttentionEntry, type AttentionSnapshot } from '../../../src/shared/attention.ts'
import {
  conversationRecordSchema,
  type ConversationRecord
} from '../../../src/shared/conversations.ts'
import { projectSchema } from '../../../src/shared/projects.ts'
import { AttentionRegistry } from '../../../src/main/attention/AttentionRegistry.ts'
import { permissionEntries } from '../../../src/main/attention/permissionEntries.ts'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import { createConversationService } from '../../support/conversationService.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

const target = { providerId: 'codex' as const, modelId: 'gpt-5-codex', effort: null }
const availableTarget = {
  providerId: 'codex' as const,
  modelId: 'gpt-5-codex',
  name: 'GPT-5 Codex',
  efforts: null,
  defaultEffort: null
}

function entry(overrides: Partial<AttentionEntry> & { id: string }): AttentionEntry {
  return {
    kind: 'failedImplementation',
    group: 'needsAttention',
    title: 'Fix login redirect',
    reason: 'Implementation Run failed.',
    note: null,
    actionLabel: 'View failed check',
    projectId: randomUUID(),
    since: '2026-12-28T12:00:00.000Z',
    source: {},
    ...overrides
  }
}

interface FakeProcessController {
  process: AgentRuntimeProcess
  emit: (message: unknown) => void
  approved: Array<number | string>
  declined: Array<number | string>
  failApprove?: () => Error
  setRunning: (running: boolean) => void
}

function createFakeProcess(): FakeProcessController {
  const listeners = new Set<RuntimeMessageListener>()
  let running = true
  let threadCounter = 0
  let turnCounter = 0
  const approved: Array<number | string> = []
  const declined: Array<number | string> = []

  const controller: FakeProcessController = {
    approved,
    declined,
    setRunning: (next) => {
      running = next
    },
    emit: (message) => {
      for (const listener of listeners) listener(message)
    },
    process: {
      get running() {
        return running
      },
      onMessage: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      openThread: async () => ({ id: `thread-${++threadCounter}` }),
      startTurn: async () => ({ id: `turn-${++turnCounter}`, status: 'inProgress' }),
      steerTurn: async () => 'unsupported',
      interruptTurn: async (threadId, turnId) => {
        controller.emit({
          method: 'turn/completed',
          params: { threadId, turn: { id: turnId, status: 'interrupted', error: null } }
        })
      },
      closeThread: async () => {},
      readContext: async () => {
        throw new Error('Not needed')
      },
      compactThread: async () => ({ status: 'unsupported' }),
      listSkills: async () => [],
      supportsDelegation: async () => false,
      approve: (id) => {
        if (controller.failApprove) throw controller.failApprove()
        approved.push(id)
      },
      decline: (id) => {
        declined.push(id)
      },
      declineElicitation: () => {},
      stop: async () => {
        running = false
      }
    }
  }
  return controller
}

function makeConversationService(
  persistence: PersistenceService,
  directoryOf: (projectId: string) => string,
  connect: () => Promise<{ process: AgentRuntimeProcess }>,
  onChanged: () => void
): ConversationService {
  return createConversationService({
    persistence,
    executionDirectory: async (projectId) => directoryOf(projectId),
    connect,
    targets: () => [availableTarget],
    defaultTarget: () => target,
    emit: () => onChanged()
  })
}

test('derives entries on every read, deduplicates IDs, and removes sources', async () => {
  const projectId = randomUUID()
  const shared = entry({ id: 'failedImplementation:1', projectId })
  const duplicate = entry({ id: 'failedImplementation:1', title: 'Duplicate copy', projectId })
  const second = entry({ id: 'failedImplementation:2', title: 'Second failure', projectId })

  let includeSecond = true
  const registry = new AttentionRegistry()
  registry.addSource(() => [shared])
  const removeSecond = registry.addSource(async () => (includeSecond ? [duplicate, second] : []))

  assert.deepEqual(await registry.entries(), [shared, second])

  includeSecond = false
  assert.deepEqual(await registry.entries(), [shared])

  includeSecond = true
  removeSecond()
  assert.deepEqual(await registry.entries(), [shared])
})

test('combines quick changes and publishes only when the list changes', async () => {
  const published: AttentionSnapshot[] = []
  let items: AttentionEntry[] = []
  let reads = 0

  const registry = new AttentionRegistry((snapshot) => published.push(snapshot))
  registry.addSource(() => {
    reads++
    return items
  })
  await registry.flush()
  assert.equal(published.length, 0)

  const first = entry({ id: 'failedImplementation:1' })
  const second = entry({ id: 'failedImplementation:2' })
  items = [first, second]
  reads = 0
  registry.changed()
  registry.changed()
  registry.changed()
  await registry.flush()

  assert.equal(reads, 1)
  assert.deepEqual(published, [{ entries: [first, second], incomplete: false }])

  // Unchanged list does not publish again.
  registry.changed()
  await registry.flush()
  assert.equal(published.length, 1)

  // Resolving one entry publishes the smaller list.
  items = [first]
  registry.changed()
  await registry.flush()
  assert.deepEqual(published, [
    { entries: [first, second], incomplete: false },
    { entries: [first], incomplete: false }
  ])
})

test('a throwing or rejecting source keeps other entries and marks snapshot incomplete', async () => {
  const published: AttentionSnapshot[] = []
  const kept = entry({ id: 'failedImplementation:1' })
  let failSync = true
  let failAsync = false

  const registry = new AttentionRegistry((snapshot) => published.push(snapshot))
  registry.addSource(() => {
    if (failSync) throw new Error('Sync source boom')
    return []
  })
  registry.addSource(async () => {
    if (failAsync) throw new Error('Async source boom')
    return [kept]
  })
  await registry.flush()

  assert.deepEqual(await registry.snapshot(), { entries: [kept], incomplete: true })
  assert.deepEqual(await registry.entries(), [kept])
  assert.deepEqual(published, [{ entries: [kept], incomplete: true }])

  // Recovering clears incomplete and publishes again.
  failSync = false
  registry.changed()
  await registry.flush()
  assert.deepEqual(published.at(-1), { entries: [kept], incomplete: false })

  // Async rejection also marks incomplete without emptying entries from other sources.
  const other = entry({ id: 'failedImplementation:2' })
  registry.addSource(() => [other])
  failAsync = true
  registry.changed()
  await registry.flush()
  assert.deepEqual(published.at(-1), { entries: [other], incomplete: true })

  // An entry whose id does not follow `kind:sourceId` fails validation for its source only.
  failAsync = false
  const removeMalformed = registry.addSource(() => [entry({ id: 'missing-prefix' })])
  await registry.flush()
  assert.deepEqual(published.at(-1), { entries: [kept, other], incomplete: true })
  removeMalformed()
  await registry.flush()
  assert.deepEqual(published.at(-1), { entries: [kept, other], incomplete: false })
})

test('counts live permission requests and test failures, drops from 3 to 2 on answer, and keeps entry on failed answer', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.commit('Initial commit')
  // Only one Conversation at a time may write in a checkout.
  const otherRepository = await temporaryRepository(t)
  await otherRepository.commit('Initial commit')
  const directory = await mkdtemp(join(tmpdir(), 'cubit-attention-live-'))
  try {
    const project = projectSchema.parse({
      id: randomUUID(),
      name: 'Alpha',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository.cwd
    })
    const otherProject = {
      ...project,
      id: randomUUID(),
      name: 'Beta',
      repositoryLocation: otherRepository.cwd
    }
    const now = new Date().toISOString()
    // Four Conversations with unread assistant messages add no attention entries.
    const unreadConversations: ConversationRecord[] = Array.from({ length: 4 }, (_, index) =>
      conversationRecordSchema.parse({
        id: randomUUID(),
        projectId: project.id,
        title: `Unread ${index + 1}`,
        titleIsCustom: true,
        turns: [
          {
            id: randomUUID(),
            messages: [
              { id: randomUUID(), role: 'user', content: 'Hi', createdAt: now },
              { id: randomUUID(), role: 'assistant', content: 'Done.', createdAt: now }
            ],
            activities: [],
            attachmentNames: [],
            attachmentMimeTypes: [],
            runId: null,
            status: 'completed',
            error: null,
            createdAt: now,
            updatedAt: now
          }
        ],
        selectedTurnId: null,
        status: 'completed',
        error: null,
        createdAt: now,
        updatedAt: now,
        provider: { threadId: null, turnId: null },
        target
      })
    )

    const persistence = new PersistenceService(directory)
    assert.equal(
      (
        await persistence.update((state) => ({
          ok: true,
          value: { ...state, projects: [project, otherProject], conversations: unreadConversations }
        }))
      ).ok,
      true
    )

    const published: AttentionSnapshot[] = []
    const registry = new AttentionRegistry((snapshot) => published.push(snapshot))
    persistence.onSaved(() => registry.changed())

    const fake = createFakeProcess()
    const conversations = makeConversationService(
      persistence,
      (projectId) => (projectId === project.id ? repository : otherRepository).cwd,
      async () => ({ process: fake.process }),
      () => registry.changed()
    )
    assert.equal((await conversations.load()).ok, true)

    registry.addSource(permissionEntries(conversations))
    const failedImpl = entry({
      id: `failedImplementation:${randomUUID()}`,
      projectId: project.id
    })
    // One failed implementation adds 1; six successful syncs add none.
    const successfulSyncs = Array.from({ length: 6 }, (_, index) => ({
      id: `sync-${index}`,
      ok: true
    }))
    registry.addSource(() => (successfulSyncs.length === 6 ? [failedImpl] : []))
    await registry.flush()

    const firstReply = await conversations.request({
      action: 'send',
      projectId: project.id,
      prompt: 'Run test suite',
      permission: 'alwaysAsk'
    })
    assert.equal(firstReply.ok, true)
    if (!firstReply.ok) return
    const firstConv = firstReply.conversation

    const secondReply = await conversations.request({
      action: 'send',
      projectId: otherProject.id,
      prompt: 'Install dependency',
      permission: 'alwaysAsk'
    })
    assert.equal(secondReply.ok, true)
    if (!secondReply.ok) return
    const secondConv = secondReply.conversation

    // Emit one pending permission request in each active Conversation.
    fake.emit({
      id: 101,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: firstConv.provider.threadId,
        turnId: firstConv.provider.turnId,
        itemId: 'cmd-1',
        reason: 'Run pnpm test'
      }
    })
    fake.emit({
      id: 102,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: secondConv.provider.threadId,
        turnId: secondConv.provider.turnId,
        itemId: 'cmd-2',
        reason: 'Run pnpm install'
      }
    })

    // Wait for background save/emit of both permission requests.
    for (let attempt = 0; attempt < 50; attempt++) {
      await registry.flush()
      if ((await registry.entries()).length === 3 && published.at(-1)?.entries.length === 3) break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }

    const beforeOpen = await registry.entries()
    assert.equal(beforeOpen.length, 3)
    assert.deepEqual(
      beforeOpen.map(({ kind }) => kind),
      ['permission', 'permission', 'failedImplementation']
    )

    // Reading repeatedly (opening and closing Inbox) leaves 3 entries.
    assert.equal((await registry.entries()).length, 3)
    assert.equal((await registry.snapshot()).entries.length, 3)

    const firstPermission = beforeOpen.find(({ source }) => source.conversationId === firstConv.id)!
    assert.equal(firstPermission.id, `permission:${firstPermission.source.activityId}`)
    assert.equal(firstPermission.group, 'needsAttention')
    assert.equal(firstPermission.projectId, project.id)
    assert.equal(firstPermission.reason, 'Run pnpm test')
    assert.equal(firstPermission.note, 'Asked by Codex')
    assert.equal(firstPermission.source.turnId, firstConv.turns[0].id)

    // A failed answer leaves the entry in the list and explains the failure.
    fake.failApprove = () => new UserFacingError('Could not reach the agent runtime.')
    const failedAnswer = await conversations.request({
      action: 'respondToPermission',
      conversationId: firstConv.id,
      activityId: firstPermission.source.activityId!,
      decision: 'allowOnce'
    })
    assert.equal(failedAnswer.ok, false)
    if (!failedAnswer.ok) assert.equal(failedAnswer.error, 'Could not reach the agent runtime.')
    await registry.flush()
    assert.equal((await registry.entries()).length, 3)
    assert.equal(published.at(-1)?.entries.length, 3)

    // Answering one request succeeds and publishes 2 entries without a refresh.
    fake.failApprove = undefined
    const answered = await conversations.request({
      action: 'respondToPermission',
      conversationId: firstConv.id,
      activityId: firstPermission.source.activityId!,
      decision: 'allowOnce'
    })
    assert.equal(answered.ok, true)
    await registry.flush()
    assert.equal((await registry.entries()).length, 2)
    assert.equal(published.at(-1)?.entries.length, 2)
    assert.equal(published.at(-1)?.incomplete, false)
    assert.equal(
      published.at(-1)?.entries.some(({ id }) => id === firstPermission.id),
      false
    )

    await conversations.flush()
    await registry.flush()
    // Stopping active Turns declines remaining pending permission requests.
    assert.equal((await registry.entries()).length, 1)
    assert.equal(published.at(-1)?.entries.length, 1)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('does not offer a pending permission request from before an application restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-attention-restart-'))
  try {
    const project = projectSchema.parse({
      id: randomUUID(),
      name: 'Restart Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: process.cwd()
    })
    const now = new Date().toISOString()
    const turnId = randomUUID()
    const activityId = randomUUID()
    const persistedConversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      title: 'Interrupted permission',
      titleIsCustom: true,
      turns: [
        {
          id: turnId,
          messages: [{ id: randomUUID(), role: 'user', content: 'Run tests', createdAt: now }],
          activities: [
            {
              id: activityId,
              providerItemId: '1',
              type: 'permission',
              status: 'pending',
              title: 'Permission requested',
              detail: 'Run pnpm test',
              createdAt: now,
              updatedAt: now
            }
          ],
          attachmentNames: [],
          attachmentMimeTypes: [],
          runId: null,
          status: 'active',
          error: null,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: turnId,
      status: 'active',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: 'old-thread', turnId: 'old-turn' },
      target
    })

    const seed = new PersistenceService(directory)
    assert.equal(
      (
        await seed.update((state) => ({
          ok: true,
          value: { ...state, projects: [project], conversations: [persistedConversation] }
        }))
      ).ok,
      true
    )

    // Restart into a brand-new PersistenceService and ConversationService.
    const persistence = new PersistenceService(directory)
    const registry = new AttentionRegistry()
    const conversations = makeConversationService(
      persistence,
      () => directory,
      async () => {
        throw new Error('Unexpected connect after restart.')
      },
      () => registry.changed()
    )
    assert.equal((await conversations.load()).ok, true)
    registry.addSource(permissionEntries(conversations))
    await registry.flush()

    // Nobody can answer the request any more.
    const readBack = await conversations.request({
      action: 'read',
      conversationId: persistedConversation.id
    })
    assert.equal(readBack.ok, true)
    if (readBack.ok) {
      assert.equal(readBack.conversation?.status, 'interrupted')
      assert.equal(readBack.conversation?.turns[0].activities[0].status, 'expired')
    }
    assert.deepEqual(await registry.entries(), [])
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})
