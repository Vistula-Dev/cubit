import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import {
  conversationRecordSchema,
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
