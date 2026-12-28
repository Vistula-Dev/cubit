import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import test from 'node:test'
import type { Conversation, ConversationRecord } from '../../../src/shared/conversations.ts'
import type {
  AgentRuntimeProcess,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import {
  compactionUpdated,
  tokenReading,
  unknownTokens,
  unsupportedTokens,
  type CompactionOutcome,
  type ThreadContext,
  type ThreadContextRequest
} from '../../../src/main/providers/threadContext.ts'
import {
  isContinuationRequiredError,
  unknownThreadContext
} from '../../../src/main/conversations/CompactionPolicy.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import type { TurnRequest } from '../../../src/main/conversations/TurnRequest.ts'

interface FakeRuntimeOptions {
  context?:
    ThreadContext | ((request: ThreadContextRequest) => ThreadContext | Promise<ThreadContext>)
  openThread?: (
    request: OpenThreadRequest,
    signal?: AbortSignal
  ) => Promise<{ id: string }> | { id: string }
  startTurn?: (
    request: StartTurnRequest,
    runtime: FakeRuntime,
    signal?: AbortSignal
  ) => Promise<StartedTurn> | StartedTurn
  compactThread?: (
    request: ThreadContextRequest,
    runtime: FakeRuntime,
    signal?: AbortSignal
  ) => Promise<CompactionOutcome> | CompactionOutcome
}

interface FakeRuntime {
  process: AgentRuntimeProcess
  listeners: Set<RuntimeMessageListener>
  emit: (message: unknown) => void
  setRunning: (value: boolean) => void
  setContext: (next: ThreadContext) => void
  openCalls: OpenThreadRequest[]
  startCalls: StartTurnRequest[]
  readContextCalls: ThreadContextRequest[]
  compactCalls: ThreadContextRequest[]
  interruptCalls: Array<{ threadId: string; turnId: string }>
}

function createFakeRuntime(options: FakeRuntimeOptions = {}): FakeRuntime {
  const listeners = new Set<RuntimeMessageListener>()
  let running = true
  let threadCounter = 0
  let turnCounter = 0
  let currentContext: ThreadContext =
    typeof options.context === 'function'
      ? unknownThreadContext
      : (options.context ?? unknownThreadContext)

  const openCalls: OpenThreadRequest[] = []
  const startCalls: StartTurnRequest[] = []
  const readContextCalls: ThreadContextRequest[] = []
  const compactCalls: ThreadContextRequest[] = []
  const interruptCalls: Array<{ threadId: string; turnId: string }> = []

  const emit = (message: unknown): void => {
    for (const listener of [...listeners]) listener(message)
  }

  const runtime: FakeRuntime = {
    process: undefined as unknown as AgentRuntimeProcess,
    listeners,
    emit,
    setRunning: (value) => {
      running = value
    },
    setContext: (next) => {
      currentContext = next
    },
    openCalls,
    startCalls,
    readContextCalls,
    compactCalls,
    interruptCalls
  }

  runtime.process = {
    get running() {
      return running
    },
    onMessage: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    openThread: async (request, signal) => {
      openCalls.push(request)
      if (options.openThread) return await options.openThread(request, signal)
      return { id: request.threadId ?? `thread-${++threadCounter}` }
    },
    startTurn: async (request, signal) => {
      startCalls.push(request)
      if (options.startTurn) return await options.startTurn(request, runtime, signal)
      return { id: `turn-${++turnCounter}`, status: 'inProgress' }
    },
    interruptTurn: async (threadId, turnId) => {
      interruptCalls.push({ threadId, turnId })
    },
    closeThread: async () => {},
    readContext: async (request) => {
      readContextCalls.push(request)
      if (typeof options.context === 'function') return await options.context(request)
      return currentContext
    },
    compactThread: async (request, signal) => {
      compactCalls.push(request)
      if (options.compactThread) return await options.compactThread(request, runtime, signal)
      return { status: 'completed' }
    },
    listSkills: async () => [],
    supportsDelegation: async () => true,
    approve: () => {},
    decline: () => {},
    declineElicitation: () => {},
    stop: async () => {
      running = false
    }
  }

  return runtime
}

function makeTurnRequest(runtime: FakeRuntime, overrides: Partial<TurnRequest> = {}): TurnRequest {
  return {
    prompt: 'Continue work',
    cwd: tmpdir(),
    permission: 'allowSafe',
    connect: async () => ({ process: runtime.process, model: 'test-model' }),
    ...overrides
  }
}

function completeCurrentTurn(
  runtime: FakeRuntime,
  threadId: string,
  turnId: string,
  text = 'Done'
): void {
  runtime.emit({
    method: 'item/completed',
    params: { threadId, turnId, item: { type: 'agentMessage', id: `msg-${turnId}`, text } }
  })
  runtime.emit({
    method: 'turn/completed',
    params: { threadId, turn: { id: turnId, status: 'completed' } }
  })
}

function existingRecord(threadId = 'thread-1'): ConversationRecord {
  const now = new Date().toISOString()
  return {
    id: randomUUID(),
    projectId: randomUUID(),
    title: 'Existing Conversation',
    titleIsCustom: true,
    turns: [
      {
        id: randomUUID(),
        messages: [
          { id: randomUUID(), role: 'user', content: 'Initial request', createdAt: now },
          { id: randomUUID(), role: 'assistant', content: 'Initial answer', createdAt: now }
        ],
        activities: [],
        promptOrigin: 'user',
        attachmentNames: [],
        attachmentMimeTypes: [],
        status: 'completed',
        error: null,
        createdAt: now,
        updatedAt: now,
        runId: null
      }
    ],
    earlierAttempts: [],
    selectedTurnId: null,
    status: 'completed',
    error: null,
    createdAt: now,
    updatedAt: now,
    provider: { threadId, turnId: null },
    target: { providerId: 'codex', modelId: 'test-model', effort: null },
    workItemId: null,
    purpose: 'general'
  }
}

test('prefers harness auto-compaction on threshold crossing within safe capacity', async () => {
  const runtime = createFakeRuntime({
    context: {
      maximum: tokenReading(200_000),
      configured: unknownTokens,
      threshold: tokenReading(167_000),
      used: tokenReading(166_500),
      compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {}, existingRecord())
  await conversation.send(makeTurnRequest(runtime, { prompt: 'x'.repeat(3_000) }))

  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 1)

  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()
  // No speculative idle/background context or compaction calls after completion.
  assert.equal(runtime.readContextCalls.length, 1)
  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.listeners.size, 0)
  conversation.dispose()
})

test('requests native compaction on threshold crossing when auto-compaction is unsupported and accounts for skills, instructions, and attachments', async () => {
  let compacted = false
  const runtime = createFakeRuntime({
    context: () => ({
      maximum: tokenReading(20_000),
      configured: tokenReading(10_000),
      threshold: tokenReading(8_000),
      used: tokenReading(compacted ? 2_000 : 7_200),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    compactThread: async () => {
      compacted = true
      return { status: 'completed' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {}, existingRecord())
  const originalPrompt = 'Apply the follow-up change carefully.'
  await conversation.send(
    makeTurnRequest(runtime, {
      prompt: originalPrompt,
      permission: 'restricted',
      developerInstructions: 'Updated idea decisions '.repeat(120),
      skills: [
        {
          id: 'a'.repeat(64),
          name: 'custom-skill',
          description: 'Detailed instructions '.repeat(40),
          path: '/workspace/skills/custom/SKILL.md',
          scope: 'project'
        }
      ],
      attachments: [
        {
          name: 'spec.txt',
          mimeType: 'text/plain',
          data: Buffer.from('requirement '.repeat(200), 'utf8').toString('base64')
        }
      ]
    })
  )

  assert.equal(runtime.compactCalls.length, 1)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(runtime.startCalls[0].sandbox, 'read-only')
  assert.equal(runtime.startCalls[0].approvalPolicy, 'never')

  completeCurrentTurn(runtime, 'thread-1', 'turn-1', 'Applied')
  await conversation.whenFinished()
  const latestTurn = conversation.projection().turns.at(-1)!
  assert.equal(latestTurn.prompt, originalPrompt)
  assert.equal(latestTurn.status, 'completed')
  assert.equal(conversation.continuationRequirement, null)
  conversation.dispose()
})

test('distinguishes oversized first request from full existing session without requesting compaction', async () => {
  const runtime = createFakeRuntime({
    context: {
      maximum: tokenReading(2_000),
      configured: unknownTokens,
      threshold: unsupportedTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {})

  await assert.rejects(
    conversation.send(makeTurnRequest(runtime, { prompt: 'x'.repeat(12_000) })),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'oversized_first_request')
      assert.equal(error.requirement.freshSessionEligible, false)
      assert.equal(error.requirement.partiallyExecuted, false)
      return true
    }
  )

  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 0)
  assert.equal(conversation.continuationRequirement?.reason, 'oversized_first_request')
  conversation.dispose()
})

test('serializes concurrent sends per session and never dispatches duplicates', async () => {
  const connectGate = Promise.withResolvers<void>()
  const runtime = createFakeRuntime()
  const conversation = new RuntimeConversation(null, () => {})

  const first = conversation.send(
    makeTurnRequest(runtime, {
      prompt: 'First prompt',
      connect: async () => {
        await connectGate.promise
        return { process: runtime.process, model: 'test-model' }
      }
    })
  )
  const second = conversation.send(makeTurnRequest(runtime, { prompt: 'Concurrent second prompt' }))

  await assert.rejects(second, /already active/)
  connectGate.resolve()
  await first

  assert.equal(runtime.startCalls.length, 1)
  assert.equal(conversation.projection().turns.length, 1)
  assert.equal(conversation.projection().turns[0].prompt, 'First prompt')
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()
  conversation.dispose()
})

test('observes in-progress native compaction across turns, holds eligible send until completion, rechecks method, and dispatches once', async () => {
  let validateCount = 0
  const runtime = createFakeRuntime({
    context: {
      maximum: tokenReading(100_000),
      configured: unknownTokens,
      threshold: tokenReading(80_000),
      used: tokenReading(15_000),
      compaction: { automatic: 'supported', manual: 'supported', background: 'supported' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {})

  // Turn 1 starts an automatic native compaction that continues after turn/completed.
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 1' }))
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(runtime, 'thread-1', 'turn-1', 'Turn 1 done')
  await conversation.whenFinished()
  // Compaction watcher stays attached only while compaction is in progress.
  assert.equal(runtime.listeners.size, 1)

  // Unrelated thread completion must not unblock thread-1.
  runtime.emit(compactionUpdated('other-thread', 'automatic', { status: 'completed' }))

  let dispatched = false
  const second = conversation
    .send(
      makeTurnRequest(runtime, {
        prompt: 'Turn 2 held until native compaction finishes',
        validateMethod: async () => {
          validateCount++
        }
      })
    )
    .then(() => {
      dispatched = true
    })

  // Give microtasks a chance; send must still be held before openThread/startTurn.
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(dispatched, false)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(runtime.compactCalls.length, 0)

  // Concurrent send while Turn 2 is held is rejected cleanly.
  await assert.rejects(
    conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 3 overlapping' })),
    /already active/
  )

  // Native compaction completes -> Turn 2 rechecks and dispatches once.
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'completed' }))
  await second
  assert.equal(dispatched, true)
  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 2)
  assert.equal(validateCount, 2)

  completeCurrentTurn(runtime, 'thread-1', 'turn-2', 'Turn 2 done')
  await conversation.whenFinished()
  assert.equal(runtime.listeners.size, 0)
  conversation.dispose()
})

test('recovers from missed compaction completion event without deadlocking', async () => {
  const runtime = createFakeRuntime()
  const conversation = new RuntimeConversation(
    null,
    () => {},
    undefined,
    null,
    () => {},
    undefined,
    {
      compactionWaitTimeoutMs: 40
    }
  )

  await conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 1' }))
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()

  // Never emit compaction completed -> timeout unblocks and dispatches safely.
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 2 after missed event' }))
  assert.equal(runtime.startCalls.length, 2)
  completeCurrentTurn(runtime, 'thread-1', 'turn-2')
  await conversation.whenFinished()
  conversation.dispose()
})

test('stop cancels a held send waiting on native compaction and cancels in-flight manual compaction', async () => {
  // 1. Stop while waiting for observed native compaction.
  const runtime = createFakeRuntime()
  const conversation = new RuntimeConversation(
    null,
    () => {},
    undefined,
    null,
    () => {},
    undefined,
    {
      compactionWaitTimeoutMs: 5_000
    }
  )
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 1' }))
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()

  const held = conversation.send(makeTurnRequest(runtime, { prompt: 'Held turn' }))
  await new Promise((resolve) => setTimeout(resolve, 20))
  await conversation.stop()
  await assert.rejects(held)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(conversation.projection().turns.at(-1)?.status, 'interrupted')
  conversation.dispose()

  // 2. Stop during manual compactThread.
  let compactionAborted = false
  const compactStarted = Promise.withResolvers<void>()
  const runtime2 = createFakeRuntime({
    context: {
      maximum: tokenReading(10_000),
      configured: unknownTokens,
      threshold: tokenReading(8_000),
      used: tokenReading(8_500),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    compactThread: async (_req, _rt, signal) => {
      compactStarted.resolve()
      await new Promise<void>((resolve) => {
        signal?.addEventListener(
          'abort',
          () => {
            compactionAborted = true
            resolve()
          },
          { once: true }
        )
      })
      return { status: 'cancelled' }
    }
  })
  const conversation2 = new RuntimeConversation(null, () => {}, existingRecord())
  const pending = conversation2.send(makeTurnRequest(runtime2, { prompt: 'Needs compaction' }))
  await compactStarted.promise
  await conversation2.stop()
  await assert.rejects(pending)
  assert.equal(compactionAborted, true)
  assert.equal(runtime2.startCalls.length, 0)
  assert.equal(conversation2.projection().turns.at(-1)?.status, 'interrupted')
  conversation2.dispose()
})

test('session replacement invalidates stale prepared context and abandons old thread compaction', async () => {
  // 1. newAttempt clears old thread and does not wait for old thread compaction.
  const runtime = createFakeRuntime()
  const conversation = new RuntimeConversation(
    null,
    () => {},
    undefined,
    null,
    () => {},
    undefined,
    {
      compactionWaitTimeoutMs: 5_000
    }
  )
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Old session turn' }))
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()

  await conversation.send(
    makeTurnRequest(runtime, { prompt: 'New session turn', newAttempt: true })
  )
  assert.equal(conversation.projection().provider.threadId, 'thread-2')
  assert.equal(runtime.startCalls.length, 2)
  completeCurrentTurn(runtime, 'thread-2', 'turn-2')
  await conversation.whenFinished()
  conversation.dispose()

  // 2. Lost thread during openThread invalidates pre-open high-usage reading from old thread.
  let openAttempt = 0
  const runtime2 = createFakeRuntime({
    context: ({ threadId }) =>
      threadId === 'thread-1'
        ? {
            maximum: tokenReading(10_000),
            configured: unknownTokens,
            threshold: tokenReading(8_000),
            used: tokenReading(9_000),
            compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
          }
        : {
            maximum: tokenReading(10_000),
            configured: unknownTokens,
            threshold: tokenReading(8_000),
            used: unknownTokens,
            compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
          },
    openThread: async (request) => {
      openAttempt++
      if (openAttempt === 1 && request.threadId === 'thread-1') {
        throw new Error('Thread not found')
      }
      return { id: 'thread-replacement' }
    }
  })
  const conversation2 = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await conversation2.send(makeTurnRequest(runtime2, { prompt: 'Continue after lost thread' }))
  // Stale thread-1 usage (9000/10000) was invalidated; no compaction called on fresh thread.
  assert.equal(runtime2.compactCalls.length, 0)
  assert.equal(runtime2.startCalls.length, 1)
  assert.equal(runtime2.startCalls[0].threadId, 'thread-replacement')
  completeCurrentTurn(runtime2, 'thread-replacement', 'turn-1')
  await conversation2.whenFinished()
  conversation2.dispose()
})

test('recovers cleanly from async pre-execution context overflow with bounded compaction and preserves Run accounting', async () => {
  const snapshots: Conversation[] = []
  const runId = randomUUID()
  const target = { providerId: 'codex' as const, modelId: 'test-model', effort: null }
  let attempt = 0
  let compacted = false

  const runtime = createFakeRuntime({
    context: () => ({
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unknown', manual: 'supported', background: 'unknown' }
    }),
    compactThread: async () => {
      compacted = true
      return { status: 'completed' }
    },
    startTurn: async ({ threadId }, rt) => {
      attempt++
      const turnId = `turn-${attempt}`
      queueMicrotask(() => {
        if (attempt === 1) {
          rt.emit({
            method: 'turn/completed',
            params: {
              threadId,
              turn: {
                id: turnId,
                status: 'failed',
                error: { message: 'context_length_exceeded: maximum context length reached' }
              }
            }
          })
        } else {
          completeCurrentTurn(rt, threadId, turnId, 'Recovered answer')
        }
      })
      return { id: turnId, status: 'inProgress' }
    }
  })

  const record = existingRecord('thread-1')
  record.turns[0].runId = runId
  const conversation = new RuntimeConversation(
    record.projectId,
    (snapshot) => {
      snapshots.push(snapshot)
    },
    record,
    target
  )

  const originalPrompt = 'Implement step 2'
  await conversation.send(
    makeTurnRequest(runtime, {
      prompt: originalPrompt,
      permission: 'allowAll',
      run: { id: runId, target }
    })
  )
  await conversation.whenFinished()

  assert.equal(compacted, true)
  assert.equal(runtime.compactCalls.length, 1)
  assert.equal(runtime.startCalls.length, 2)
  // Original permissions and prompt were preserved identically on retry.
  assert.equal(runtime.startCalls[1].approvalPolicy, 'never')
  assert.equal(runtime.startCalls[1].sandbox, 'workspace-write')
  assert.deepEqual(runtime.startCalls[1].input, runtime.startCalls[0].input)

  const finalProjection = conversation.projection()
  assert.equal(finalProjection.turns.length, 2)
  assert.equal(finalProjection.turns[1].prompt, originalPrompt)
  assert.equal(finalProjection.turns[1].runId, runId)
  assert.equal(finalProjection.turns[1].assistantText, 'Recovered answer')
  assert.equal(finalProjection.turns[1].status, 'completed')
  // Run accounting never saw a spurious failed turn transition during transparent recovery.
  assert.equal(
    snapshots.some((snap) => snap.turns.at(-1)?.status === 'failed'),
    false
  )
  assert.equal(conversation.continuationRequirement, null)
  conversation.dispose()
})

test('bounds repeated context overflow to one recovery attempt and returns typed continuation requirement', async () => {
  let attempt = 0
  const runtime = createFakeRuntime({
    context: {
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    startTurn: async ({ threadId }, rt) => {
      attempt++
      const turnId = `turn-${attempt}`
      queueMicrotask(() => {
        rt.emit({
          method: 'turn/completed',
          params: {
            threadId,
            turn: {
              id: turnId,
              status: 'failed',
              error: { message: 'prompt is too long: exceeds context window' }
            }
          }
        })
      })
      return { id: turnId, status: 'inProgress' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Keep going' }))
  await conversation.whenFinished()

  assert.equal(runtime.compactCalls.length, 1)
  assert.equal(runtime.startCalls.length, 2)
  assert.equal(conversation.projection().turns.at(-1)?.status, 'failed')
  assert.equal(conversation.continuationRequirement?.kind, 'continuation_required')
  assert.equal(conversation.continuationRequirement?.reason, 'repeated_overflow')
  assert.equal(conversation.continuationRequirement?.freshSessionEligible, true)
  assert.equal(conversation.continuationRequirement?.partiallyExecuted, false)
  conversation.dispose()
})

test('does not retry a partially executed Turn after context overflow', async () => {
  const runtime = createFakeRuntime({
    context: {
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    startTurn: async ({ threadId }, rt) => {
      const turnId = 'turn-partial'
      queueMicrotask(() => {
        rt.emit({
          method: 'item/started',
          params: {
            threadId,
            turnId,
            item: {
              type: 'fileChange',
              id: 'edit-1',
              status: 'inProgress',
              changes: [{ path: 'src/app.ts', kind: { type: 'update' } }]
            }
          }
        })
        rt.emit({
          method: 'turn/completed',
          params: {
            threadId,
            turn: {
              id: turnId,
              status: 'failed',
              error: { message: 'context_length_exceeded' }
            }
          }
        })
      })
      return { id: turnId, status: 'inProgress' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Edit files' }))
  await conversation.whenFinished()

  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(conversation.projection().turns.at(-1)?.status, 'failed')
  assert.equal(conversation.continuationRequirement?.reason, 'partially_executed_turn')
  assert.equal(conversation.continuationRequirement?.partiallyExecuted, true)
  assert.equal(conversation.continuationRequirement?.freshSessionEligible, false)
  conversation.dispose()
})

test('non-context errors (quota, authentication, output, ambiguous) never trigger compaction or retry', async () => {
  const cases = [
    { message: '429 Too Many Requests: rate_limit_exceeded', expected: 'quota' },
    { message: '401 Unauthorized: invalid API key', expected: 'authentication' },
    { message: 'Response stopped: max_output_tokens exceeded', expected: 'output' },
    { message: 'Unexpected ECONNRESET from runtime', expected: 'other' }
  ] as const

  for (const { message, expected } of cases) {
    const runtime = createFakeRuntime({
      context: {
        maximum: unknownTokens,
        configured: unknownTokens,
        threshold: unknownTokens,
        used: unknownTokens,
        compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
      },
      startTurn: async ({ threadId }, rt) => {
        const turnId = 'turn-err'
        queueMicrotask(() => {
          rt.emit({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { id: turnId, status: 'failed', error: { message } }
            }
          })
        })
        return { id: turnId, status: 'inProgress' }
      }
    })

    const conversation = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
    await conversation.send(makeTurnRequest(runtime, { prompt: 'Work' }))
    await conversation.whenFinished()

    assert.equal(runtime.compactCalls.length, 0, message)
    assert.equal(runtime.startCalls.length, 1, message)
    assert.equal(conversation.lastFailureKind, expected, message)
    assert.equal(conversation.continuationRequirement, null, message)
    assert.equal(conversation.projection().turns.at(-1)?.error, message)
    conversation.dispose()
  }
})

test('blocks dispatch if validateMethod fails on recheck after compaction', async () => {
  let checks = 0
  let compacted = false
  const runtime = createFakeRuntime({
    context: () => ({
      maximum: tokenReading(10_000),
      configured: unknownTokens,
      threshold: tokenReading(8_000),
      used: tokenReading(compacted ? 2_000 : 8_200),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    compactThread: async () => {
      compacted = true
      return { status: 'completed' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await assert.rejects(
    conversation.send(
      makeTurnRequest(runtime, {
        prompt: 'Run with method',
        validateMethod: async () => {
          checks++
          if (checks === 2) throw new Error('Skill method changed during compaction.')
        }
      })
    ),
    /Skill method changed/
  )

  assert.equal(checks, 2)
  assert.equal(runtime.compactCalls.length, 1)
  assert.equal(runtime.startCalls.length, 0)
  conversation.dispose()
})

test('returns typed continuation requirement when manual compaction fails or leaves insufficient room', async () => {
  // 1. Compaction fails.
  const failingRuntime = createFakeRuntime({
    context: {
      maximum: tokenReading(10_000),
      configured: unknownTokens,
      threshold: tokenReading(8_000),
      used: tokenReading(9_000),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    compactThread: async () => ({ status: 'failed', message: 'Summary timed out' })
  })
  const conv1 = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await assert.rejects(
    conv1.send(makeTurnRequest(failingRuntime, { prompt: 'Go on' })),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'native_compaction_failed')
      assert.equal(error.requirement.freshSessionEligible, true)
      assert.match(error.message, /Summary timed out/)
      return true
    }
  )
  assert.equal(failingRuntime.startCalls.length, 0)
  conv1.dispose()

  // 2. Compaction completes but usage still exceeds safe capacity.
  const insufficientRuntime = createFakeRuntime({
    context: {
      maximum: tokenReading(10_000),
      configured: unknownTokens,
      threshold: tokenReading(8_000),
      used: tokenReading(9_000),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    compactThread: async () => ({ status: 'completed' })
  })
  const conv2 = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await assert.rejects(
    conv2.send(makeTurnRequest(insufficientRuntime, { prompt: 'Go on' })),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'compaction_insufficient')
      assert.equal(error.requirement.freshSessionEligible, true)
      return true
    }
  )
  assert.equal(insufficientRuntime.compactCalls.length, 1)
  assert.equal(insufficientRuntime.startCalls.length, 0)
  conv2.dispose()
})

test('stop cancels an in-flight async overflow recovery cleanly without dispatching a retry', async () => {
  const recoveryStarted = Promise.withResolvers<void>()
  let recoveryAborted = false
  const runtime = createFakeRuntime({
    context: {
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    startTurn: async ({ threadId }, rt) => {
      queueMicrotask(() => {
        rt.emit({
          method: 'turn/completed',
          params: {
            threadId,
            turn: {
              id: 'turn-1',
              status: 'failed',
              error: { message: 'context_length_exceeded' }
            }
          }
        })
      })
      return { id: 'turn-1', status: 'inProgress' }
    },
    compactThread: async (_req, _rt, signal) => {
      recoveryStarted.resolve()
      await new Promise<void>((resolve) => {
        signal?.addEventListener(
          'abort',
          () => {
            recoveryAborted = true
            resolve()
          },
          { once: true }
        )
      })
      return { status: 'cancelled' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Work' }))
  await recoveryStarted.promise
  await conversation.stop()
  await conversation.whenFinished()

  assert.equal(recoveryAborted, true)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(conversation.projection().turns.at(-1)?.status, 'interrupted')
  conversation.dispose()
})

test('handles synchronous startTurn context overflow with bounded recovery and rejects repeated sync overflow', async () => {
  let attempt = 0
  const runtime = createFakeRuntime({
    context: {
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    startTurn: async () => {
      attempt++
      if (attempt === 1) throw new Error('context_length_exceeded: prompt too long')
      return { id: 'turn-recovered', status: 'inProgress' }
    }
  })

  const conv1 = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await conv1.send(makeTurnRequest(runtime, { prompt: 'Sync overflow recover' }))
  assert.equal(runtime.compactCalls.length, 1)
  assert.equal(runtime.startCalls.length, 2)
  completeCurrentTurn(runtime, 'thread-1', 'turn-recovered', 'Recovered sync')
  await conv1.whenFinished()
  assert.equal(conv1.finalAssistantText, 'Recovered sync')
  conv1.dispose()

  const alwaysOverflow = createFakeRuntime({
    context: {
      maximum: unknownTokens,
      configured: unknownTokens,
      threshold: unknownTokens,
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    },
    startTurn: async () => {
      throw new Error('context_length_exceeded')
    }
  })
  const conv2 = new RuntimeConversation(null, () => {}, existingRecord('thread-1'))
  await assert.rejects(
    conv2.send(makeTurnRequest(alwaysOverflow, { prompt: 'Always overflows' })),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'repeated_overflow')
      return true
    }
  )
  assert.equal(alwaysOverflow.compactCalls.length, 1)
  assert.equal(alwaysOverflow.startCalls.length, 2)
  conv2.dispose()
})

test('distinguishes first-request overflow when context limits were unknown without calling compactThread', async () => {
  const runtime = createFakeRuntime({
    context: unknownThreadContext,
    startTurn: async ({ threadId }, rt) => {
      queueMicrotask(() => {
        rt.emit({
          method: 'turn/completed',
          params: {
            threadId,
            turn: {
              id: 'turn-1',
              status: 'failed',
              error: { message: 'prompt is too long for this model' }
            }
          }
        })
      })
      return { id: 'turn-1', status: 'inProgress' }
    }
  })

  const conversation = new RuntimeConversation(null, () => {})
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Huge first prompt' }))
  await conversation.whenFinished()

  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(conversation.continuationRequirement?.reason, 'oversized_first_request')
  assert.equal(conversation.continuationRequirement?.freshSessionEligible, false)
  conversation.dispose()
})

test('processStopped and selectTarget clear background compaction watchers and unblock held sends', async () => {
  const runtime = createFakeRuntime()
  const conversation = new RuntimeConversation(
    null,
    () => {},
    undefined,
    null,
    () => {},
    undefined,
    {
      compactionWaitTimeoutMs: 5_000
    }
  )

  await conversation.send(makeTurnRequest(runtime, { prompt: 'Turn 1' }))
  runtime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()
  assert.equal(runtime.listeners.size, 1)

  // Switching provider invalidates session and removes background watcher.
  await conversation.selectTarget({ providerId: 'claude', modelId: 'sonnet', effort: null })
  assert.equal(runtime.listeners.size, 0)
  assert.equal(conversation.projection().provider.threadId, null)
  conversation.dispose()

  // Codex exit while a send is held waiting on native compaction unblocks and interrupts cleanly.
  const codexRuntime = createFakeRuntime()
  const codexConv = new RuntimeConversation(
    null,
    () => {},
    undefined,
    null,
    () => {},
    undefined,
    {
      compactionWaitTimeoutMs: 5_000
    }
  )
  await codexConv.send(makeTurnRequest(codexRuntime, { prompt: 'Codex turn 1' }))
  codexRuntime.emit(compactionUpdated('thread-1', 'automatic', { status: 'started' }))
  completeCurrentTurn(codexRuntime, 'thread-1', 'turn-1')
  await codexConv.whenFinished()

  const held = codexConv.send(makeTurnRequest(codexRuntime, { prompt: 'Codex turn 2' }))
  await new Promise((resolve) => setTimeout(resolve, 20))
  codexRuntime.setRunning(false)
  await codexConv.processStopped()
  await assert.rejects(held)
  assert.equal(codexRuntime.startCalls.length, 1)
  codexConv.dispose()
})

test('uses catalog contextTokens fallback when runtime reports unknown capacity', async () => {
  const runtime = createFakeRuntime({ context: unknownThreadContext })
  const conversation = new RuntimeConversation(null, () => {})

  await assert.rejects(
    conversation.send(
      makeTurnRequest(runtime, {
        prompt: 'x'.repeat(9_000),
        contextTokens: 2_000
      })
    ),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'oversized_first_request')
      assert.equal(error.requirement.capacity.effectiveTokens, 2_000)
      return true
    }
  )
  assert.equal(runtime.startCalls.length, 0)
  conversation.dispose()
})
