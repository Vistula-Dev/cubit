import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import type { ConversationRecord } from '../../src/shared/conversations.ts'
import type {
  AgentRuntimeProcess,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from '../../src/main/providers/AgentRuntimeProcess.ts'
import type {
  CompactionOutcome,
  ThreadContext,
  ThreadContextRequest
} from '../../src/main/providers/threadContext.ts'
import { unknownThreadContext } from '../../src/main/conversations/CompactionPolicy.ts'
import type { TurnRequest } from '../../src/main/conversations/TurnRequest.ts'

export interface FakeRuntimeOptions {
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

export interface FakeRuntime {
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

export function createFakeRuntime(options: FakeRuntimeOptions = {}): FakeRuntime {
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
    steerTurn: async () => 'unsupported',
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

export function makeTurnRequest(
  runtime: FakeRuntime,
  overrides: Partial<TurnRequest> = {}
): TurnRequest {
  return {
    prompt: 'Continue work',
    cwd: tmpdir(),
    permission: 'allowSafe',
    connect: async () => ({ process: runtime.process, model: 'test-model' }),
    ...overrides
  }
}

export function completeCurrentTurn(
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

export function existingRecord(threadId = 'thread-1'): ConversationRecord {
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
    queuedMessages: [],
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
