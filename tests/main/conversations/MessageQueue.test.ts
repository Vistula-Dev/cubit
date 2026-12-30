import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AgentRunSlot } from '../../../src/main/AgentRunSlot.ts'
import { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import type {
  AgentRuntimeProcess,
  RuntimeInput,
  StartedTurn,
  OpenThreadRequest,
  SteerOutcome,
  SteerTurnRequest,
  StartTurnRequest
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { unknownThreadContext } from '../../../src/main/conversations/CompactionPolicy.ts'
import {
  conversationRecordSchema,
  type Conversation,
  type ConversationEvent
} from '../../../src/shared/conversations.ts'
import { projectSchema, workItemSchema } from '../../../src/shared/projects.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'

const target = { providerId: 'codex' as const, modelId: 'gpt-5-codex', effort: null }
const availableTarget = {
  providerId: 'codex' as const,
  modelId: 'gpt-5-codex',
  name: 'GPT-5 Codex',
  efforts: null,
  defaultEffort: null
}

interface RecordedTurn {
  threadId: string
  turnId: string
  cwd: string
  approvalPolicy?: string
  sandbox?: string
  input: RuntimeInput[]
}

/** Controllable in-memory AgentRuntimeProcess for deterministic queue lifecycle tests. */
class FakeRuntimeProcess implements AgentRuntimeProcess {
  readonly startedTurns: RecordedTurn[] = []
  completeImmediately = false
  readonly steered: SteerTurnRequest[] = []
  steer: () => Promise<SteerOutcome> = async () => 'accepted'
  private readonly listeners = new Set<(message: unknown) => boolean | void>()
  private threadSeq = 0
  private turnSeq = 0
  private active = true

  get running(): boolean {
    return this.active
  }

  onMessage(listener: (message: unknown) => boolean | void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async openThread({ threadId }: OpenThreadRequest): Promise<{ id: string }> {
    return { id: threadId ?? `thread-${++this.threadSeq}` }
  }

  async startTurn(params: StartTurnRequest): Promise<StartedTurn> {
    const turnId = `turn-${++this.turnSeq}`
    this.startedTurns.push({
      threadId: params.threadId,
      turnId,
      cwd: params.cwd,
      approvalPolicy: params.approvalPolicy,
      sandbox: params.sandbox,
      input: params.input
    })
    return {
      id: turnId,
      status: this.completeImmediately ? 'completed' : 'inProgress',
      error: null
    }
  }

  steerTurn(request: SteerTurnRequest): Promise<SteerOutcome> {
    this.steered.push(request)
    return this.steer()
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.finishTurn(threadId, turnId, 'interrupted')
  }

  closeThread(): Promise<void> {
    return Promise.resolve()
  }

  async readContext(): Promise<typeof unknownThreadContext> {
    return unknownThreadContext
  }

  async compactThread(): Promise<{ status: 'unsupported' }> {
    return { status: 'unsupported' }
  }

  async listSkills(): Promise<[]> {
    return []
  }

  async supportsDelegation(): Promise<boolean> {
    return false
  }

  async stop(): Promise<void> {
    this.active = false
  }

  approve(): void {
    return undefined
  }
  decline(): void {
    return undefined
  }
  declineElicitation(): void {
    return undefined
  }

  finishTurn(
    threadId: string,
    turnId: string,
    status: 'completed' | 'failed' | 'interrupted' = 'completed',
    error?: string
  ): void {
    const payload = {
      method: 'turn/completed',
      params: {
        threadId,
        turn: {
          id: turnId,
          status,
          ...(error ? { error: { message: error } } : {})
        }
      }
    }
    for (const listener of [...this.listeners]) listener(payload)
  }

  finishLatest(status: 'completed' | 'failed' | 'interrupted' = 'completed', error?: string): void {
    const latest = this.startedTurns.at(-1)
    assert.ok(latest, 'Expected at least one started turn')
    this.finishTurn(latest.threadId, latest.turnId, status, error)
  }
}

function initGitRepo(cwd: string): void {
  execFileSync('git', ['init', '--initial-branch=main', cwd])
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Initial commit'], { cwd })
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 4000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for condition')
}

async function createHarness(options?: { maxConcurrentRuns?: number }): Promise<{
  dir: string
  repo: string
  projectId: string
  runtime: FakeRuntimeProcess
  persistence: PersistenceService
  runs: AgentRunSlot
  service: ConversationService
  events: ConversationEvent[]
  setRepo: (nextRepo: string) => void
  reload: () => Promise<ConversationService>
  cleanup: () => Promise<void>
}> {
  const dir = await mkdtemp(join(tmpdir(), 'cubit-queue-'))
  const repo = join(dir, 'repo')
  initGitRepo(repo)
  const projectId = randomUUID()
  const project = projectSchema.parse({
    id: projectId,
    name: 'Queue Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repo
  })
  const persistence = new PersistenceService(dir)
  assert.equal(
    (
      await persistence.update((state) => ({
        ok: true,
        value: { ...state, projects: [project] }
      }))
    ).ok,
    true
  )
  const runtime = new FakeRuntimeProcess()
  const runs = new AgentRunSlot(() => options?.maxConcurrentRuns ?? 4)
  const events: ConversationEvent[] = []
  let currentRepo = repo

  const buildService = (p: PersistenceService): ConversationService =>
    new ConversationService({
      persistence: p,
      executionDirectory: async () => currentRepo,
      workItemDirectory: async () => currentRepo,
      locateWorkItemDirectory: async () => currentRepo,
      prepareWorkItemDirectory: async () => currentRepo,
      prepareWorkItemForExecution: async () => {},
      connect: async () => ({ process: runtime, model: target.modelId }),
      targets: () => [availableTarget],
      defaultTarget: () => target,
      preferredTarget: () => null,
      removeAgentCredits: () => true,
      estimateDifficulty: async () => {
        throw new Error('Unexpected estimate')
      },
      claimRun: (runId) => runs.claim(runId),
      releaseRun: (runId) => runs.release(runId),
      describeRun: (runId, read) => runs.describe(runId, read),
      activeWorkChanged: () => undefined,
      emit: (event) => events.push(event),
      emitStream: () => {},
      emitSkills: () => {}
    })

  const service = buildService(persistence)
  assert.equal((await service.load()).ok, true)

  return {
    dir,
    repo,
    projectId,
    runtime,
    persistence,
    runs,
    service,
    events,
    setRepo: (nextRepo: string) => {
      currentRepo = nextRepo
    },
    reload: async () => {
      const freshPersistence = new PersistenceService(dir)
      const freshService = buildService(freshPersistence)
      assert.equal((await freshService.load()).ok, true)
      return freshService
    },
    cleanup: async () => {
      await service.flush()
      await rm(dir, { recursive: true, force: true, maxRetries: 5 })
    }
  }
}

function readPrompt(turn: RecordedTurn): string {
  const text = turn.input.find((item) => item.type === 'text')?.text ?? ''
  // Continuation recovery can prepend retained history when a new provider thread is needed.
  return text.replace(/^This is a new session[\s\S]*?\n\nCurrent request:\n/, '')
}

test('queues two messages while active, holds both on Stop, and runs them once in order on Resume', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id
    assert.equal(harness.runtime.startedTurns.length, 1)

    const queued1 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Queued one',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(queued1.ok, true)
    if (!queued1.ok) return
    assert.equal(queued1.conversation.queuedMessages.length, 1)
    assert.equal(queued1.conversation.queuedMessages[0].prompt, 'Queued one')
    assert.equal(queued1.conversation.queuedMessages[0].holdReason, null)

    const queued2 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Queued two',
      permission: 'allowAll',
      branch: 'main'
    })
    assert.equal(queued2.ok, true)
    if (!queued2.ok) return
    assert.deepEqual(
      queued2.conversation.queuedMessages.map((m) => m.prompt),
      ['Queued one', 'Queued two']
    )

    // Press Stop: both queued messages are held and neither starts.
    const stopped = await harness.service.request({ action: 'stop', conversationId })
    assert.equal(stopped.ok, true)
    if (!stopped.ok) return
    assert.equal(harness.runtime.startedTurns.length, 1)
    assert.equal(stopped.conversation.queuedMessages.length, 2)
    assert.deepEqual(
      stopped.conversation.queuedMessages.map((m) => m.holdReason),
      ['stopped', 'stopped']
    )

    // Resume from two windows concurrently: starts the first message exactly once.
    const [resumeA, resumeB] = await Promise.all([
      harness.service.request({ action: 'resumeQueue', conversationId }),
      harness.service.request({ action: 'resumeQueue', conversationId })
    ])
    assert.equal(resumeA.ok, true)
    assert.equal(resumeB.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'Queued one')
    assert.equal(harness.runtime.startedTurns[1].approvalPolicy, 'on-request')

    // Completing Queued one automatically starts Queued two once.
    harness.runtime.finishLatest('completed')
    await waitFor(() => harness.runtime.startedTurns.length === 3)
    assert.equal(readPrompt(harness.runtime.startedTurns[2]), 'Queued two')
    assert.equal(harness.runtime.startedTurns[2].approvalPolicy, 'never')

    // Completing Queued two leaves queue empty and starts nothing else.
    harness.runtime.finishLatest('completed')
    const finalRead = await harness.service.request({ action: 'read', conversationId })
    assert.equal(finalRead.ok, true)
    if (!finalRead.ok) return
    const finalConversation: Conversation | null = finalRead.conversation
    assert.equal(finalConversation?.queuedMessages.length, 0)
    assert.equal(harness.runtime.startedTurns.length, 3)
  } finally {
    await harness.cleanup()
  }
})

test('failed Turn holds the queue until Resume', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    const queued = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'After failure',
      permission: 'allowSafe'
    })
    assert.equal(queued.ok, true)

    harness.runtime.finishLatest('failed', 'Provider error')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages[0]?.holdReason === 'failed'
    })
    assert.equal(harness.runtime.startedTurns.length, 1)

    const resumed = await harness.service.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'After failure')
  } finally {
    await harness.cleanup()
  }
})

test('queued messages and attachments survive restart, stay held, and send files on Resume', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    const noteContent = 'Queued attachment contents'
    const queued = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Inspect note',
      permission: 'allowSafe',
      attachments: [
        {
          name: 'note.txt',
          mimeType: 'text/plain',
          data: Buffer.from(noteContent).toString('base64')
        }
      ]
    })
    assert.equal(queued.ok, true)
    if (!queued.ok) return
    assert.deepEqual(queued.conversation.queuedMessages[0].attachmentNames, ['note.txt'])

    // Simulate an abrupt restart (new PersistenceService + ConversationService reading disk).
    await harness.persistence.flush()
    const restarted = await harness.reload()
    const read = await restarted.request({ action: 'read', conversationId })
    assert.equal(read.ok, true)
    if (!read.ok) return
    assert.equal(read.conversation?.queuedMessages.length, 1)
    assert.equal(read.conversation?.queuedMessages[0].holdReason, 'restarted')
    assert.deepEqual(read.conversation?.queuedMessages[0].attachmentNames, ['note.txt'])
    assert.equal(harness.runtime.startedTurns.length, 1)

    const resumed = await restarted.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    const promptText = readPrompt(harness.runtime.startedTurns[1])
    assert.match(promptText, /Inspect note/)
    assert.match(promptText, /note\.txt/)
    const match = promptText.match(/Attached files:\n(.+)$/)
    assert.ok(match, 'Expected attached file path in prompt')
    assert.equal(await readFile(match[1].trim(), 'utf8'), noteContent)
    await restarted.flush()
  } finally {
    await harness.cleanup()
  }
})

test('removing a queued message removes it before it can start', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    const q1 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Skip me',
      permission: 'allowSafe'
    })
    assert.equal(q1.ok, true)
    if (!q1.ok) return
    const q1Id = q1.conversation.queuedMessages[0].id

    const q2 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Run me',
      permission: 'allowSafe'
    })
    assert.equal(q2.ok, true)

    const removed = await harness.service.request({
      action: 'removeQueuedMessage',
      conversationId,
      messageId: q1Id
    })
    assert.ok(removed.ok, removed.ok ? undefined : removed.error)
    if (!removed.ok) return
    assert.deepEqual(
      removed.conversation.queuedMessages.map((m) => m.prompt),
      ['Run me']
    )

    harness.runtime.finishLatest('completed')
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'Run me')
  } finally {
    await harness.cleanup()
  }
})

test('holds a queued message with the reason when the branch changes in a terminal', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    const queued = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'On main only',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(queued.ok, true)

    // Switch branch in a terminal while the message waits.
    execFileSync('git', ['switch', '-c', 'other'], { cwd: harness.repo })

    harness.runtime.finishLatest('completed')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages[0]?.holdReason === 'branchChanged'
    })
    const heldRead = await harness.service.request({ action: 'read', conversationId })
    assert.equal(heldRead.ok, true)
    if (!heldRead.ok) return
    assert.match(heldRead.conversation?.queuedMessages[0]?.holdDetail ?? '', /main.*other/)
    assert.equal(harness.runtime.startedTurns.length, 1)

    // Resuming while still on the other branch keeps it held.
    const stillHeld = await harness.service.request({ action: 'resumeQueue', conversationId })
    assert.equal(stillHeld.ok, true)
    if (!stillHeld.ok) return
    assert.equal(stillHeld.conversation.queuedMessages[0]?.holdReason, 'branchChanged')
    assert.equal(harness.runtime.startedTurns.length, 1)

    // Returning to main allows Resume to start it.
    execFileSync('git', ['switch', 'main'], { cwd: harness.repo })
    const resumed = await harness.service.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'On main only')
  } finally {
    await harness.cleanup()
  }
})

test('holds a queued message when the checkout path changes', async () => {
  const harness = await createHarness()
  try {
    const secondRepo = join(harness.dir, 'repo-2')
    initGitRepo(secondRepo)

    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Original checkout',
      permission: 'allowSafe'
    })

    harness.setRepo(secondRepo)
    harness.runtime.finishLatest('completed')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages[0]?.holdReason === 'checkoutChanged'
    })
    assert.equal(harness.runtime.startedTurns.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('holds a queued message when allowed access changes (e.g. promoted to read-only planning)', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'Write something',
      permission: 'allowAll'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Follow up with writes',
      permission: 'allowAll'
    })

    // Bind the conversation to a planning Work Item (where only restricted access is allowed).
    const workItemId = randomUUID()
    const item = workItemSchema.parse({
      id: workItemId,
      projectId: harness.projectId,
      name: 'Planned Item',
      description: '',
      assistanceMode: true,
      ordering: 0,
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' }),
        createWorkItemTimelineEntry({
          type: 'planning_started',
          description: 'Planning started.',
          payload: {
            difficulty: 'easy',
            rationale: 'Scoped.',
            modelCategory: 'balanced',
            reasoningEffort: 'low',
            uncertainty: 'low',
            missingContext: '',
            executionLimits: { wallClockMinutes: 30 }
          }
        })
      ]
    })
    const saved = await harness.persistence.load()
    assert.equal(saved.ok, true)
    if (!saved.ok) return
    const currentRecord = saved.value.conversations.find((c) => c.id === conversationId)!
    await harness.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: [...state.workItems, item],
        conversations: state.conversations.map((c) =>
          c.id === conversationId
            ? { ...currentRecord, workItemId, purpose: 'planning' as const }
            : c
        )
      }
    }))
    const reloaded = await harness.reload()
    const resumed = await reloaded.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    if (!resumed.ok) return
    assert.equal(resumed.conversation.queuedMessages[0]?.holdReason, 'accessChanged')
    assert.equal(harness.runtime.startedTurns.length, 1)
    await reloaded.flush()
  } finally {
    await harness.cleanup()
  }
})

test('accepting Implementation holds waiting queued messages and never reopens without confirmation', async () => {
  const harness = await createHarness()
  try {
    const baseCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: harness.repo,
      encoding: 'utf8'
    }).trim()
    const workItemId = randomUUID()
    const runId = randomUUID()
    const turnId = randomUUID()
    const conversationId = randomUUID()
    const now = new Date().toISOString()

    const workItem = workItemSchema.parse({
      id: workItemId,
      projectId: harness.projectId,
      name: 'Queued Implementation',
      description: '',
      assistanceMode: true,
      ordering: 0,
      workspace: {
        branch: 'main',
        sourceBranch: 'main',
        baseCommit
      },
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' }),
        createWorkItemTimelineEntry({
          type: 'implementation_plan_accepted',
          description: 'Accepted.',
          payload: { content: 'Plan', proposalId: randomUUID(), version: 1 }
        })
      ],
      implementationRuns: [
        {
          id: runId,
          profile: {
            target,
            accessScope: 'workspace-write',
            interactionMode: 'autonomous',
            executionLimits: { wallClockMinutes: 30 }
          },
          status: 'paused',
          startedAt: now,
          finishedAt: null,
          turnId
        }
      ]
    })

    const implConversation = conversationRecordSchema.parse({
      id: conversationId,
      projectId: harness.projectId,
      workItemId,
      purpose: 'implementation',
      title: 'Queued Implementation - Implementation',
      titleIsCustom: true,
      turns: [
        {
          id: turnId,
          messages: [{ id: randomUUID(), role: 'user', content: 'Implement it', createdAt: now }],
          activities: [],
          promptOrigin: 'user',
          attachmentNames: [],
          attachmentMimeTypes: [],
          status: 'interrupted',
          error: null,
          runId,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: turnId,
      status: 'interrupted',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target,
      queuedMessages: [
        {
          id: randomUUID(),
          prompt: 'Do not reopen automatically',
          attachmentNames: [],
          attachmentMimeTypes: [],
          permission: 'allowAll',
          branch: 'main',
          checkoutBranch: 'main',
          confirmUnownedBranch: false,
          checkout: harness.repo,
          holdReason: 'stopped',
          holdDetail: 'Queue held after Stop.',
          createdAt: now
        }
      ]
    })

    await harness.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: [workItem],
        conversations: [implConversation]
      }
    }))
    const service = await harness.reload()

    // Make an uncommitted change so Implementation can be accepted.
    await writeFile(join(harness.repo, 'change.txt'), 'implemented\n')

    // Mark the implementation as accepted (simulating finishImplementation recording acceptance).
    await harness.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === workItemId
            ? {
                ...item,
                implementationRuns: item.implementationRuns.map((run) => ({
                  ...run,
                  status: 'completed' as const,
                  finishedAt: new Date().toISOString()
                })),
                timeline: [
                  ...item.timeline,
                  createWorkItemTimelineEntry({
                    agentRunId: runId,
                    type: 'implementation_accepted',
                    description: 'Implementation accepted.',
                    payload: { output: 'Done', commit: baseCommit, message: 'Commit' }
                  })
                ]
              }
            : item
        )
      }
    }))
    const afterAccept = await harness.reload()

    // Resuming without explicit confirmation holds with implementationAccepted and starts no Turn.
    const unconfirmed = await afterAccept.request({ action: 'resumeQueue', conversationId })
    assert.equal(unconfirmed.ok, true)
    if (!unconfirmed.ok) return
    assert.equal(unconfirmed.conversation.queuedMessages[0]?.holdReason, 'implementationAccepted')
    assert.equal(harness.runtime.startedTurns.length, 0)

    // Resuming with explicit confirmation reopens Implementation and starts the Turn.
    const confirmed = await afterAccept.request({
      action: 'resumeQueue',
      conversationId,
      confirmReopenImplementation: true
    })
    assert.equal(confirmed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 1)
    assert.equal(readPrompt(harness.runtime.startedTurns[0]), 'Do not reopen automatically')

    await service.flush()
    await afterAccept.flush()
  } finally {
    await harness.cleanup()
  }
})

test('holds a queued Work Item Run message when all Run slots are occupied by other work', async () => {
  const harness = await createHarness({ maxConcurrentRuns: 1 })
  try {
    const baseCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: harness.repo,
      encoding: 'utf8'
    }).trim()
    const workItemId = randomUUID()
    const runId = randomUUID()
    const turnId = randomUUID()
    const conversationId = randomUUID()
    const now = new Date().toISOString()

    const workItem = workItemSchema.parse({
      id: workItemId,
      projectId: harness.projectId,
      name: 'Slotted Implementation',
      description: '',
      assistanceMode: true,
      ordering: 0,
      workspace: {
        branch: 'main',
        sourceBranch: 'main',
        baseCommit
      },
      timeline: [
        createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
      ],
      implementationRuns: [
        {
          id: runId,
          profile: {
            target,
            accessScope: 'workspace-write',
            interactionMode: 'autonomous',
            executionLimits: { wallClockMinutes: 30 }
          },
          status: 'paused',
          startedAt: now,
          finishedAt: null,
          turnId
        }
      ]
    })

    const implConversation = conversationRecordSchema.parse({
      id: conversationId,
      projectId: harness.projectId,
      workItemId,
      purpose: 'implementation',
      title: 'Slotted Implementation - Implementation',
      titleIsCustom: true,
      turns: [
        {
          id: turnId,
          messages: [{ id: randomUUID(), role: 'user', content: 'Implement it', createdAt: now }],
          activities: [],
          promptOrigin: 'user',
          attachmentNames: [],
          attachmentMimeTypes: [],
          status: 'completed',
          error: null,
          runId,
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
      target,
      queuedMessages: [
        {
          id: randomUUID(),
          prompt: 'Wait for a Run slot',
          attachmentNames: [],
          attachmentMimeTypes: [],
          permission: 'allowAll',
          branch: 'main',
          checkoutBranch: 'main',
          confirmUnownedBranch: false,
          checkout: harness.repo,
          holdReason: 'stopped',
          holdDetail: 'Queue held after Stop.',
          createdAt: now
        }
      ]
    })

    await harness.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: [workItem],
        conversations: [implConversation]
      }
    }))
    const service = await harness.reload()

    // Another Run occupies the only Run slot.
    const otherRunId = randomUUID()
    harness.runs.claim(otherRunId)

    const blocked = await service.request({ action: 'resumeQueue', conversationId })
    assert.equal(blocked.ok, true)
    if (!blocked.ok) return
    assert.equal(blocked.conversation.queuedMessages.length, 1)
    assert.equal(blocked.conversation.queuedMessages[0]?.holdReason, 'runCapacity')
    assert.equal(harness.runtime.startedTurns.length, 0)

    // Once the other Run releases its slot, Resume starts the queued message.
    harness.runs.release(otherRunId)
    const resumed = await service.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 1)
    assert.equal(readPrompt(harness.runtime.startedTurns[0]), 'Wait for a Run slot')

    await service.flush()
  } finally {
    await harness.cleanup()
  }
})

test('synchronous Turn completion still drains all remaining queued messages in order', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Fast one',
      permission: 'allowSafe'
    })
    await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Fast two',
      permission: 'allowSafe'
    })

    // Queued turns complete immediately inside startTurn.
    harness.runtime.completeImmediately = true
    harness.runtime.finishLatest('completed')

    await waitFor(() => harness.runtime.startedTurns.length === 3)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'Fast one')
    assert.equal(readPrompt(harness.runtime.startedTurns[2]), 'Fast two')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages.length === 0
    })
  } finally {
    await harness.cleanup()
  }
})

test('removing a held head message unblocks and starts the next unheld queued message', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    const q1 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Held on main',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(q1.ok, true)
    if (!q1.ok) return
    const q1Id = q1.conversation.queuedMessages[0].id

    // Switch branch before queueing q2 so q1 fails branch check while q2 matches 'other'.
    execFileSync('git', ['switch', '-c', 'other'], { cwd: harness.repo })
    const q2 = await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Valid on other',
      permission: 'allowSafe',
      branch: 'other'
    })
    assert.equal(q2.ok, true)

    harness.runtime.finishLatest('completed')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages[0]?.holdReason === 'branchChanged'
    })

    // Removing the held head message lets the valid second message start immediately.
    const removed = await harness.service.request({
      action: 'removeQueuedMessage',
      conversationId,
      messageId: q1Id
    })
    assert.ok(removed.ok, removed.ok ? undefined : removed.error)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.match(
      readPrompt(harness.runtime.startedTurns[1]),
      /(?:^|\nCurrent request:\n)Valid on other$/
    )
  } finally {
    await harness.cleanup()
  }
})

test('writable message queued after terminal branch switch holds and resumes once returned to its branch', async () => {
  const harness = await createHarness()
  try {
    const first = await harness.service.request({
      action: 'send',
      projectId: harness.projectId,
      prompt: 'First turn',
      permission: 'allowSafe',
      branch: 'main'
    })
    assert.equal(first.ok, true)
    if (!first.ok) return
    const conversationId = first.conversation.id

    // Terminal switches to 'other' while the disabled composer still shows 'main'.
    execFileSync('git', ['switch', '-c', 'other'], { cwd: harness.repo })
    await harness.service.request({
      action: 'send',
      conversationId,
      prompt: 'Intended for main',
      permission: 'allowSafe',
      branch: 'main'
    })

    harness.runtime.finishLatest('completed')
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.queuedMessages[0]?.holdReason === 'branchChanged'
    })

    // Returning the checkout to 'main' lets Resume start the message.
    execFileSync('git', ['switch', 'main'], { cwd: harness.repo })
    const resumed = await harness.service.request({ action: 'resumeQueue', conversationId })
    assert.equal(resumed.ok, true)
    await waitFor(() => harness.runtime.startedTurns.length === 2)
    assert.equal(readPrompt(harness.runtime.startedTurns[1]), 'Intended for main')
  } finally {
    await harness.cleanup()
  }
})

async function startTurnToSteer(
  harness: Awaited<ReturnType<typeof createHarness>>
): Promise<{ conversationId: string; steer: () => ReturnType<ConversationService['request']> }> {
  const first = await harness.service.request({
    action: 'send',
    projectId: harness.projectId,
    prompt: 'First turn',
    permission: 'allowSafe'
  })
  assert.ok(first.ok)
  const conversationId = first.conversation.id
  return {
    conversationId,
    steer: () =>
      harness.service.request({
        action: 'send',
        conversationId,
        prompt: 'Use local time',
        permission: 'allowSafe',
        steer: true
      })
  }
}

test('a Turn that completes while a message is accepted keeps the message and starts no other', async () => {
  const harness = await createHarness()
  try {
    const { conversationId, steer } = await startTurnToSteer(harness)
    const answer = Promise.withResolvers<SteerOutcome>()
    harness.runtime.steer = () => answer.promise
    const reply = steer()
    await waitFor(() => harness.runtime.steered.length === 1)
    harness.runtime.finishLatest('completed')
    answer.resolve('accepted')
    assert.ok((await reply).ok)
    await waitFor(async () => {
      const read = await harness.service.request({ action: 'read', conversationId })
      return read.ok && read.conversation?.status === 'completed'
    })
    const read = await harness.service.request({ action: 'read', conversationId })
    assert.ok(read.ok && read.conversation)
    assert.deepEqual(
      read.conversation.turns.map(({ messages }) => messages.map(({ content }) => content)),
      [['First turn', 'Use local time']]
    )
    assert.deepEqual(read.conversation.queuedMessages, [])
    assert.equal(harness.runtime.startedTurns.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('a message that misses a stopped Turn waits in the queue instead of starting again', async () => {
  const harness = await createHarness()
  try {
    const { conversationId, steer } = await startTurnToSteer(harness)
    const answer = Promise.withResolvers<SteerOutcome>()
    harness.runtime.steer = () => answer.promise
    const reply = steer()
    await waitFor(() => harness.runtime.steered.length === 1)
    const stopped = harness.service.request({ action: 'stop', conversationId })
    answer.resolve('turnEnded')
    assert.ok((await stopped).ok)
    assert.ok((await reply).ok)
    await harness.service.settled(conversationId)
    const read = await harness.service.request({ action: 'read', conversationId })
    assert.ok(read.ok && read.conversation)
    assert.deepEqual(
      read.conversation.queuedMessages.map(({ prompt, holdReason }) => [prompt, holdReason]),
      [['Use local time', 'stopped']]
    )
    assert.equal(harness.runtime.startedTurns.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('a message that could not be delivered is reported and not kept', async () => {
  const harness = await createHarness()
  try {
    const { conversationId, steer } = await startTurnToSteer(harness)
    harness.runtime.steer = async () => {
      throw new Error('Connection lost')
    }
    assert.equal((await steer()).ok, false)
    const read = await harness.service.request({ action: 'read', conversationId })
    assert.ok(read.ok && read.conversation)
    assert.equal(read.conversation.turns[0].messages.length, 1)
    assert.deepEqual(read.conversation.queuedMessages, [])
  } finally {
    await harness.cleanup()
  }
})
