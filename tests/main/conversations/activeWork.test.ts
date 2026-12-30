import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { after, test } from 'node:test'
import { ActiveWorkRegistry } from '../../../src/main/activeWork/ActiveWorkRegistry.ts'
import { AgentRunSlot } from '../../../src/main/AgentRunSlot.ts'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import type { ActiveWork } from '../../../src/shared/activeWork.ts'
import type { ConversationReply } from '../../../src/shared/conversations.ts'
import { workItemSchema } from '../../../src/shared/projects.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'
import { createConversationService } from '../../support/conversationService.ts'
import {
  removeTemporaryPersistence,
  savedState,
  saveProject,
  temporaryPersistence
} from '../../support/persistence.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'
import { waitFor } from '../../support/waitFor.ts'

after(removeTemporaryPersistence)

const target = { providerId: 'codex' as const, modelId: 'model', effort: null }
const projectId = randomUUID()

interface Fixture {
  service: ConversationService
  registry: ActiveWorkRegistry
  /** Every list that the windows were sent. */
  published: ActiveWork[][]
  workItemIds: string[]
  /** Passes a message of the agent to the active Turn. */
  receive: (message: object) => void
}

/** Two Work Items of one Project that share a single place, with estimates that never end. */
async function fixture(agentStarts = true, directory = tmpdir()): Promise<Fixture> {
  const persistence = temporaryPersistence()
  await saveProject(persistence, projectId, directory)
  const workItems = ['Refund export', 'Dark mode'].map((name, ordering) =>
    workItemSchema.parse({
      id: randomUUID(),
      projectId,
      name,
      description: '',
      assistanceMode: true,
      ordering,
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
      ]
    })
  )
  await persistence.update((state) => ({ ok: true, value: { ...state, workItems } }))
  const published: ActiveWork[][] = []
  const registry = new ActiveWorkRegistry((list) => published.push(list))
  const slot = new AgentRunSlot(
    () => 1,
    {
      project: (id) => persistence.cachedState()?.projects.find((one) => one.id === id)?.name,
      workItem: (id) => persistence.cachedState()?.workItems.find((one) => one.id === id)?.name
    },
    registry.changed
  )
  let listener: RuntimeMessageListener = () => false
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (next) => {
      listener = next
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    steerTurn: async () => 'unsupported',
    interruptTurn: async () => {},
    closeThread: async () => {},
    readContext: async () => {
      throw new Error('Not needed')
    },
    compactThread: async () => ({ status: 'unsupported' }),
    listSkills: async () => [],
    supportsDelegation: async () => false,
    approve: () => {},
    decline: () => {},
    declineElicitation: () => {},
    stop: async () => {}
  }
  const service = createConversationService({
    persistence,
    executionDirectory: async () => directory,
    connect: async () => {
      if (!agentStarts) throw new Error('No agent.')
      return { process }
    },
    targets: () => [{ ...target, name: 'Model', efforts: null, defaultEffort: null }],
    claimRun: (id) => slot.claim(id),
    releaseRun: (id) => slot.release(id),
    describeRun: (id, read) => slot.describe(id, read),
    activeWorkChanged: registry.changed,
    estimateDifficulty: (_input, signal) =>
      new Promise((_resolve, reject) => {
        const cancel = (): void => reject(new UserFacingError('Cancelled.'))
        if (signal.aborted) cancel()
        else signal.addEventListener('abort', cancel, { once: true })
      })
  })
  await service.load()
  registry.addSource(() => slot.activeWork())
  registry.addSource(() => service.activeWork())
  return {
    service,
    registry,
    published,
    workItemIds: (await savedState(persistence)).workItems.map(({ id }) => id),
    receive: (message) => listener(message)
  }
}

function startPlanning(
  { service }: Fixture,
  workItemId: string
): Promise<ConversationReply<'startPlanning'>> {
  return service.request({
    action: 'startPlanning',
    workItemId,
    estimateTarget: target,
    planningTarget: target
  })
}

test('a refused start names the Run that works, and may start once that Run ended', async () => {
  const f = await fixture()
  const [refund, darkMode] = f.workItemIds
  const started = await startPlanning(f, refund)
  assert.ok(started.ok)
  const refused = await startPlanning(f, darkMode)
  assert.equal(
    refused.ok ? null : refused.error,
    '1 Run is working. Project is estimating “Refund export”. Started just now.'
  )
  assert.deepEqual(
    f.published.at(-1)?.map(({ activity, workItemId, usesRunPlace }) => ({
      activity,
      workItemId,
      usesRunPlace
    })),
    [{ activity: 'estimating', workItemId: refund, usesRunPlace: true }]
  )
  await f.service.request({ action: 'stop', conversationId: started.conversation.id })
  await waitFor(() => f.published.at(-1)?.length === 0)
  assert.equal((await startPlanning(f, darkMode)).ok, true)
  await f.service.flush()
})

test('of two starts at the same moment exactly one gets the last place', async () => {
  const f = await fixture()
  const replies = await Promise.all(f.workItemIds.map((id) => startPlanning(f, id)))
  assert.deepEqual(replies.map(({ ok }) => ok).sort(), [false, true])
  const refused = replies.find((reply) => !reply.ok)
  assert.match(refused?.ok === false ? refused.error : '', /^1 Run is working\. /)
  assert.equal(f.registry.snapshot().length, 1)
  await f.service.flush()
})

test('an ordinary Turn is listed until it ends and says when it waits for the user', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.commit('Base')
  const f = await fixture(true, repository.cwd)
  const reply = await f.service.request({
    action: 'send',
    projectId,
    prompt: 'Hello',
    permission: 'alwaysAsk',
    target
  })
  assert.ok(reply.ok)
  const conversationId = reply.conversation.id
  const [work] = f.published.at(-1)!
  assert.deepEqual(
    [work.activity, work.usesRunPlace, work.waiting, work.projectId, work.conversationId],
    ['answering', false, false, projectId, conversationId]
  )
  f.receive({
    id: 1,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 'thread', turnId: 'turn', itemId: 'item' }
  })
  await waitFor(() => f.published.at(-1)?.[0]?.waiting)
  f.receive({
    method: 'turn/completed',
    params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } }
  })
  await waitFor(() => f.published.at(-1)?.length === 0)
  await f.service.flush()
})

test('a Turn that fails leaves the list', async () => {
  const f = await fixture(false)
  const reply = await f.service.request({ action: 'send', projectId, prompt: 'Hello', target })
  assert.equal(reply.ok, false)
  assert.equal(
    f.published.some((list) => list.length === 1),
    true
  )
  assert.deepEqual(f.published.at(-1), [])
})
