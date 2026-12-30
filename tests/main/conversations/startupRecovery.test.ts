import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { recoverRecord, toRecord } from '../../../src/main/conversations/conversationRecords.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import {
  conversationRecordSchema,
  summarizeConversation,
  type ConversationPermission,
  type ConversationRecord
} from '../../../src/shared/conversations.ts'
import { projectSchema, workItemSchema, type WorkItemData } from '../../../src/shared/projects.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'

const target = { providerId: 'codex' as const, modelId: 'gpt-5-codex', effort: null }
const availableTarget = {
  providerId: 'codex' as const,
  modelId: 'gpt-5-codex',
  name: 'GPT-5 Codex',
  efforts: null,
  defaultEffort: null
}

function makeConversationService(persistence: PersistenceService): ConversationService {
  return new ConversationService({
    persistence,
    executionDirectory: async () => process.cwd(),
    workItemDirectory: async () => process.cwd(),
    locateWorkItemDirectory: async () => process.cwd(),
    prepareWorkItemDirectory: async () => process.cwd(),
    prepareWorkItemForExecution: async () => {},
    connect: async () => {
      throw new Error('Unexpected provider connection during startup recovery test.')
    },
    targets: () => [availableTarget],
    defaultTarget: () => target,
    preferredTarget: () => null,
    removeAgentCredits: () => true,
    estimateDifficulty: async () => {
      throw new Error('Unexpected difficulty estimate during startup recovery test.')
    },
    claimRun: () => {},
    releaseRun: () => {},
    describeRun: () => {},
    activeWorkChanged: () => {},
    emit: () => {},
    emitStream: () => {},
    emitSkills: () => {}
  })
}

const samplePlan = [
  '## Scope',
  'Implement feature cleanly.',
  '',
  '## Changes',
  'Update the affected modules.',
  '',
  '## Verification',
  'Run pnpm check.',
  '',
  '## Assumptions',
  'Existing contracts remain unchanged.'
].join('\n')

test('cold startup with 55 completed Work Items performs 1 disk read and 0 writes', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-cold-start-clean-'))
  try {
    const project = projectSchema.parse({
      id: randomUUID(),
      name: 'Large Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: process.cwd()
    })
    const now = new Date().toISOString()
    const workItems: WorkItemData[] = []
    const conversations: ConversationRecord[] = []
    for (let i = 0; i < 55; i++) {
      const workItemId = randomUUID()
      const turnId = randomUUID()
      workItems.push(
        workItemSchema.parse({
          id: workItemId,
          projectId: project.id,
          name: `Completed Item ${i}`,
          description: 'Done',
          assistanceMode: true,
          ordering: i,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' }),
            createWorkItemTimelineEntry({
              type: 'implementation_plan_ready',
              description: 'Implementation Plan is ready.',
              conversationTurnId: turnId,
              payload: samplePlan
            })
          ],
          implementationRuns: [
            {
              id: randomUUID(),
              profile: {
                target,
                accessScope: 'workspace-write',
                interactionMode: 'autonomous'
              },
              status: 'completed',
              startedAt: now,
              finishedAt: now,
              turnId: null
            }
          ]
        })
      )
      conversations.push(
        conversationRecordSchema.parse({
          id: randomUUID(),
          projectId: project.id,
          workItemId,
          purpose: 'planning',
          title: `Completed Item ${i}`,
          titleIsCustom: true,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Plan it', createdAt: now },
                { id: randomUUID(), role: 'assistant', content: samplePlan, createdAt: now }
              ],
              citations: [],
              activities: [],
              attachmentNames: [],
              attachmentMimeTypes: [],
              runId: null,
              status: 'completed',
              error: null,
              implementationPlan: samplePlan,
              createdAt: now,
              updatedAt: now
            }
          ],
          selectedTurnId: turnId,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: null, turnId: null },
          target
        })
      )
    }

    const seed = new PersistenceService(directory)
    assert.equal(
      (
        await seed.update((state) => ({
          ok: true,
          value: { ...state, projects: [project], workItems, conversations }
        }))
      ).ok,
      true
    )

    // Cold startup with a brand-new PersistenceService & ConversationService.
    const readSpy = context.mock.method(fs, 'readFile')
    const renameSpy = context.mock.method(fs, 'rename')
    syncBuiltinESMExports()

    const persistence = new PersistenceService(directory)
    const service = makeConversationService(persistence)
    const loaded = await service.load()
    assert.equal(loaded.ok, true)

    assert.equal(readSpy.mock.callCount(), 1)
    assert.equal(renameSpy.mock.callCount(), 0)
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('cold startup consolidates orphan cleanup, plan backfill, interrupted runs, and pending estimates into 1 write', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-cold-start-recover-'))
  try {
    const project = projectSchema.parse({
      id: randomUUID(),
      name: 'Recovery Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: process.cwd()
    })
    const now = new Date().toISOString()

    // 1. Item with missing implementation_plan_ready timeline entry.
    const planItemId = randomUUID()
    const planTurnId = randomUUID()
    const planItem = workItemSchema.parse({
      id: planItemId,
      projectId: project.id,
      name: 'Needs plan backfill',
      description: '',
      assistanceMode: true,
      ordering: 0,
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
      ]
    })
    const planConversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      workItemId: planItemId,
      purpose: 'planning',
      title: 'Plan',
      titleIsCustom: true,
      turns: [
        {
          id: planTurnId,
          messages: [
            { id: randomUUID(), role: 'user', content: 'Plan it', createdAt: now },
            { id: randomUUID(), role: 'assistant', content: samplePlan, createdAt: now }
          ],
          citations: [],
          activities: [],
          attachmentNames: [],
          attachmentMimeTypes: [],
          runId: null,
          status: 'completed',
          error: null,
          implementationPlan: samplePlan,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: planTurnId,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })

    // 2. Item with an interrupted active implementation run and active conversation turn.
    const runItemId = randomUUID()
    const runId = randomUUID()
    const runTurnId = randomUUID()
    const runItem = workItemSchema.parse({
      id: runItemId,
      projectId: project.id,
      name: 'Interrupted Run',
      description: '',
      assistanceMode: true,
      ordering: 1,
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
      ],
      implementationRuns: [
        {
          id: runId,
          profile: { target, accessScope: 'workspace-write', interactionMode: 'autonomous' },
          status: 'active',
          startedAt: now,
          finishedAt: null,
          turnId: runTurnId
        }
      ]
    })
    const runConversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      workItemId: runItemId,
      purpose: 'implementation',
      title: 'Implementation',
      titleIsCustom: true,
      turns: [
        {
          id: runTurnId,
          messages: [{ id: randomUUID(), role: 'user', content: 'Build it', createdAt: now }],
          citations: [],
          activities: [],
          attachmentNames: [],
          attachmentMimeTypes: [],
          runId,
          status: 'active',
          error: null,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: runTurnId,
      status: 'active',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })

    // 3. Item with pending planning estimate.
    const estimateItem = workItemSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      name: 'Pending Estimate',
      description: '',
      assistanceMode: true,
      ordering: 2,
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' }),
        createWorkItemTimelineEntry({
          type: 'planning_requested',
          description: 'Planning requested.',
          payload: { estimateTarget: target, planningTarget: target }
        })
      ]
    })

    // 4. Orphan conversation referencing a deleted Work Item.
    const orphanConversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      workItemId: randomUUID(),
      purpose: 'planning',
      title: 'Orphan',
      titleIsCustom: true,
      turns: [],
      selectedTurnId: null,
      status: 'idle',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })

    const seed = new PersistenceService(directory)
    assert.equal(
      (
        await seed.update((state) => ({
          ok: true,
          value: {
            ...state,
            projects: [project],
            workItems: [planItem, runItem, estimateItem],
            conversations: [planConversation, runConversation, orphanConversation]
          }
        }))
      ).ok,
      true
    )

    const readSpy = context.mock.method(fs, 'readFile')
    const renameSpy = context.mock.method(fs, 'rename')
    syncBuiltinESMExports()

    const persistence = new PersistenceService(directory)
    const service = makeConversationService(persistence)
    const loaded = await service.load()
    assert.equal(loaded.ok, true)

    assert.equal(readSpy.mock.callCount(), 1)
    assert.equal(renameSpy.mock.callCount(), 1)

    const recovered = await persistence.load()
    assert.equal(recovered.ok, true)
    if (!recovered.ok) return
    assert.equal(
      recovered.value.conversations.some(({ id }) => id === orphanConversation.id),
      false
    )
    const recoveredRunConversation = recovered.value.conversations.find(
      ({ id }) => id === runConversation.id
    )
    assert.equal(recoveredRunConversation?.status, 'interrupted')
    assert.equal(
      recovered.value.workItems
        .find(({ id }) => id === planItemId)
        ?.timeline.some((entry) => entry.type === 'implementation_plan_ready'),
      true
    )
    assert.equal(
      recovered.value.workItems.find(({ id }) => id === runItemId)?.implementationRuns[0].status,
      'failed'
    )
    assert.equal(
      recovered.value.workItems
        .find(({ id }) => id === estimateItem.id)
        ?.timeline.some((entry) => entry.type === 'planning_failed'),
      true
    )
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

/** A Conversation whose Turn waits for an answer to a permission request, or runs restricted. */
async function runningConversation(permission: ConversationPermission = 'alwaysAsk'): Promise<{
  conversation: RuntimeConversation
  endTurn: (status: string, message?: string) => void
}> {
  let receive: RuntimeMessageListener = () => false
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (listener) => {
      receive = listener
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    steerTurn: async () => 'unsupported',
    interruptTurn: async () => endTurn('interrupted'),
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
  const endTurn = (status: string, message?: string): void =>
    void receive({
      method: 'turn/completed',
      params: {
        threadId: 'thread',
        turn: { id: 'turn', status, error: message ? { message } : null }
      }
    })
  const conversation = new RuntimeConversation(randomUUID(), () => {})
  await conversation.send({
    prompt: 'Work',
    cwd: tmpdir(),
    connect: async () => ({ process }),
    permission
  })
  receive({
    id: 1,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 'thread', turnId: 'turn', itemId: 'item' }
  })
  return { conversation, endTurn }
}

/** The Conversation as the next start of the application reads it. */
function afterRestart(conversation: RuntimeConversation): ConversationRecord {
  return recoverRecord(conversationRecordSchema.parse(toRecord(conversation.projection())))
}

test('a Turn that ran when Cubit ended unexpectedly expires its request and says so', async () => {
  const { conversation } = await runningConversation()
  assert.equal(conversation.summary().pendingPermission, true)
  const recovered = afterRestart(conversation)
  const turn = recovered.turns[0]
  assert.equal(turn.status, 'interrupted')
  assert.equal(turn.endedBy, 'crash')
  assert.equal(turn.error, null)
  assert.equal(turn.diff, undefined)
  assert.deepEqual(
    turn.activities.map(({ status }) => status),
    ['expired']
  )
  assert.equal(summarizeConversation(recovered).pendingPermission, false)

  // Planning cannot have changed files.
  const planning = { ...toRecord(conversation.projection()), workItemId: randomUUID() }
  assert.equal(recoverRecord({ ...planning, purpose: 'planning' }).turns[0].diff, '')
})

test('quitting names the end of a Turn even when its provider reports a failure', async () => {
  const { conversation, endTurn } = await runningConversation()
  conversation.expectEnd('quit')
  endTurn('failed', 'The provider exited.')
  await conversation.whenFinished()
  const recovered = afterRestart(conversation)
  assert.equal(recovered.status, 'interrupted')
  assert.equal(recovered.turns[0].endedBy, 'quit')
  assert.equal(recovered.turns[0].error, null)
  assert.equal(recovered.turns[0].activities[0].status, 'expired')
  assert.equal(summarizeConversation(recovered).pendingPermission, false)
})

test('a stopped Turn keeps its reason, its time and whether files changed', async () => {
  const { conversation } = await runningConversation()
  await conversation.stop('user')
  const { id, updatedAt } = conversation.projection().turns[0]
  await conversation.setTurnDiff(id, '')
  await delay(5)
  await conversation.rename('Renamed later')
  const [turn] = afterRestart(conversation).turns
  assert.equal(turn.endedBy, 'user')
  assert.equal(turn.diff, '')
  assert.equal(turn.updatedAt, updatedAt)

  const restricted = await runningConversation('restricted')
  await restricted.conversation.stop('timeLimit', 'Too slow.')
  const [limited] = afterRestart(restricted.conversation).turns
  assert.equal(limited.status, 'failed')
  assert.equal(limited.error, 'Too slow.')
  assert.equal(limited.endedBy, 'timeLimit')
  assert.equal(limited.diff, '')
})

test('a Turn that finished or failed by itself has no other end', async () => {
  for (const status of ['completed', 'failed']) {
    const { conversation, endTurn } = await runningConversation()
    endTurn(status)
    await conversation.whenFinished()
    const [turn] = afterRestart(conversation).turns
    assert.equal(turn.status, status)
    assert.equal(turn.endedBy, undefined)
  }
})
