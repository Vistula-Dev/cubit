import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AgentRuntimeProcess,
  OpenThreadRequest,
  RewindThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { unknownThreadContext } from '../../../src/main/conversations/CompactionPolicy.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { createConversationService } from '../../support/conversationService.ts'
import { saveProject } from '../../support/persistence.ts'
import { waitFor } from '../../support/waitFor.ts'

interface FakeRewindRuntime {
  process: AgentRuntimeProcess
  openCalls: OpenThreadRequest[]
  startCalls: StartTurnRequest[]
  rewindCalls: RewindThreadRequest[]
  completeLatestTurn: (replyText?: string, status?: 'completed' | 'failed') => void
  failNextResume: () => void
  holdNextTurn: () => void
}

function createFakeRuntime(
  options: {
    nativeRewind?: (request: RewindThreadRequest) => Promise<void>
  } = {}
): FakeRewindRuntime {
  const listeners = new Set<RuntimeMessageListener>()
  const openCalls: OpenThreadRequest[] = []
  const startCalls: StartTurnRequest[] = []
  const rewindCalls: RewindThreadRequest[] = []
  let threadCounter = 0
  let turnCounter = 0
  let failResumeOnce = false
  let holdNext = false
  let pendingTurn: { threadId: string; turnId: string; promptText: string } | null = null

  const emit = (message: unknown): void => {
    for (const listener of [...listeners]) listener(message)
  }

  const finishTurn = (
    threadId: string,
    turnId: string,
    replyText: string,
    status: 'completed' | 'failed' = 'completed'
  ): void => {
    if (status === 'completed') {
      emit({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: { id: `msg-${turnId}`, type: 'agentMessage', text: replyText }
        }
      })
    }
    emit({
      method: 'turn/completed',
      params: {
        threadId,
        turn: {
          id: turnId,
          status,
          error: status === 'failed' ? { message: 'Simulated turn failure' } : null
        }
      }
    })
  }

  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    openThread: async (request) => {
      openCalls.push(request)
      if (request.threadId && failResumeOnce) {
        failResumeOnce = false
        throw new Error('Thread not found on provider.')
      }
      return { id: request.threadId ?? `thread-${++threadCounter}` }
    },
    startTurn: async (request): Promise<StartedTurn> => {
      startCalls.push(request)
      const turnId = `turn-${++turnCounter}`
      const promptText = request.input
        .filter((item): item is { type: 'text'; text: string } => item.type === 'text')
        .map((item) => item.text)
        .join('\n')
      if (holdNext) {
        holdNext = false
        pendingTurn = { threadId: request.threadId, turnId, promptText }
        return { id: turnId, status: 'inProgress' }
      }
      setImmediate(() => finishTurn(request.threadId, turnId, `Reply to ${promptText}`))
      return { id: turnId, status: 'inProgress' }
    },
    interruptTurn: async () => {},
    closeThread: async () => {},
    readContext: async () => unknownThreadContext,
    compactThread: async () => ({ status: 'unsupported' }),
    listSkills: async () => [],
    supportsDelegation: async () => false,
    approve: () => {},
    decline: () => {},
    declineElicitation: () => {},
    ...(options.nativeRewind
      ? {
          rewindThread: async (request: RewindThreadRequest) => {
            rewindCalls.push(request)
            await options.nativeRewind!(request)
          }
        }
      : {})
  }

  return {
    process,
    openCalls,
    startCalls,
    rewindCalls,
    completeLatestTurn: (replyText = 'Delayed reply', status = 'completed') => {
      if (!pendingTurn) throw new Error('No pending turn to complete.')
      const { threadId, turnId } = pendingTurn
      pendingTurn = null
      finishTurn(threadId, turnId, replyText, status)
    },
    failNextResume: () => {
      failResumeOnce = true
    },
    holdNextTurn: () => {
      holdNext = true
    }
  }
}

function promptTextOf(call: StartTurnRequest): string {
  return call.input
    .filter((item): item is { type: 'text'; text: string } => item.type === 'text')
    .map((item) => item.text)
    .join('\n')
}

async function createServiceFixture(options: {
  directory: string
  projectId: string
  runtime: FakeRewindRuntime
}): Promise<{
  persistence: PersistenceService
  service: ReturnType<typeof createConversationService>
}> {
  const persistence = new PersistenceService(options.directory)
  await saveProject(persistence, options.projectId, options.directory)
  const service = createConversationService({
    persistence,
    executionDirectory: async () => options.directory,
    connect: async () => ({ process: options.runtime.process, model: 'test-model' })
  })
  const loaded = await service.load()
  expect(loaded.ok).toBe(true)
  return { persistence, service }
}

async function sendCompletedTurn(
  service: ReturnType<typeof createConversationService>,
  params:
    | {
        projectId: string
        prompt: string
        attachments?: Array<{ name: string; mimeType: string; data: string }>
      }
    | {
        conversationId: string
        prompt: string
        attachments?: Array<{ name: string; mimeType: string; data: string }>
      }
): Promise<string> {
  const reply = await service.request({ action: 'send', ...params })
  if (!reply.ok) throw new Error(reply.error)
  const conversationId = reply.conversation.id
  await waitFor(async () => {
    const read = await service.request({ action: 'read', conversationId })
    return (
      read.ok &&
      read.conversation !== null &&
      read.conversation.status !== 'active' &&
      read.conversation.status !== 'starting'
    )
  })
  return conversationId
}

describe('Conversation rewind and earlier attempts', () => {
  test('rewinds a four-Turn Conversation to the second, replays only the first two Turns on a new session, and restores all four in order', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-rewind-'))
    const projectId = crypto.randomUUID()
    const runtime = createFakeRuntime()
    let service: ReturnType<typeof createConversationService> | undefined
    try {
      ;({ service } = await createServiceFixture({ directory, projectId, runtime }))
      const conversationId = await sendCompletedTurn(service, {
        projectId,
        prompt: 'First question'
      })
      await sendCompletedTurn(service, { conversationId, prompt: 'Second question' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Third question' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Fourth question' })

      const before = await service.request({ action: 'read', conversationId })
      if (!before.ok || !before.conversation) throw new Error('Expected Conversation')
      const [turn1, turn2, turn3, turn4] = before.conversation.turns
      expect(before.conversation.turns).toHaveLength(4)
      expect(before.conversation.earlierAttempts).toHaveLength(0)

      // Pre-check before mutating anything.
      expect(service.canRewind(conversationId, turn2.id)).toEqual({
        ok: true,
        mode: 'newSession',
        movedTurnCount: 2
      })

      const attempt = await service.rewind(conversationId, turn2.id)
      expect(attempt).not.toBeNull()
      expect(attempt!.afterTurnId).toBe(turn2.id)
      expect(attempt!.turns.map(({ id }) => id)).toEqual([turn3.id, turn4.id])

      const rewound = await service.request({ action: 'read', conversationId })
      if (!rewound.ok || !rewound.conversation) throw new Error('Expected Conversation')
      expect(rewound.conversation.turns.map(({ id }) => id)).toEqual([turn1.id, turn2.id])
      expect(rewound.conversation.earlierAttempts).toHaveLength(1)
      expect(rewound.conversation.earlierAttempts[0].turns.map(({ id }) => id)).toEqual([
        turn3.id,
        turn4.id
      ])
      expect(rewound.conversation.selectedTurnId).toBe(turn2.id)
      expect(rewound.conversation.provider).toEqual({
        threadId: null,
        turnId: null,
        replayHistory: true
      })

      // Immediate restore brings all four Turns back in their original order without creating empty attempts.
      expect(service.canRestoreAttempt(conversationId, attempt!.id)).toEqual({
        ok: true,
        mode: 'newSession',
        movedTurnCount: 0
      })
      const replacedOnImmediateRestore = await service.restoreAttempt(conversationId, attempt!.id)
      expect(replacedOnImmediateRestore).toEqual([])
      const restoredImmediately = await service.request({ action: 'read', conversationId })
      if (!restoredImmediately.ok || !restoredImmediately.conversation)
        throw new Error('Expected Conversation')
      expect(restoredImmediately.conversation.turns.map(({ id }) => id)).toEqual([
        turn1.id,
        turn2.id,
        turn3.id,
        turn4.id
      ])
      expect(restoredImmediately.conversation.earlierAttempts).toHaveLength(0)

      // Rewind again to Turn 2, then send a new Turn and check the prompt sent to the agent.
      const secondAttempt = await service.rewind(conversationId, turn2.id)
      expect(secondAttempt).not.toBeNull()
      const openCountBefore = runtime.openCalls.length
      await sendCompletedTurn(service, { conversationId, prompt: 'Fifth branch prompt' })

      const newOpen = runtime.openCalls[openCountBefore]
      expect(newOpen.threadId).toBeUndefined()
      const dispatchedPrompt = promptTextOf(runtime.startCalls.at(-1)!)
      expect(dispatchedPrompt).toContain('First question')
      expect(dispatchedPrompt).toContain('Second question')
      expect(dispatchedPrompt).toContain('Fifth branch prompt')
      expect(dispatchedPrompt).not.toContain('Third question')
      expect(dispatchedPrompt).not.toContain('Fourth question')

      // Subsequent Turn resumes the new provider session directly without replaying history again.
      const sixthOpenIndex = runtime.openCalls.length
      await sendCompletedTurn(service, { conversationId, prompt: 'Sixth continuation prompt' })
      expect(runtime.openCalls[sixthOpenIndex].threadId).toBeDefined()
      expect(promptTextOf(runtime.startCalls.at(-1)!)).toBe('Sixth continuation prompt')

      // Restoring the earlier attempt keeps Turns 5 and 6 as another earlier attempt.
      const replaced = await service.restoreAttempt(conversationId, secondAttempt!.id)
      expect(replaced).toHaveLength(1)
      expect(replaced[0].afterTurnId).toBe(turn2.id)
      expect(replaced[0].turns.map(({ messages }) => messages[0].content)).toEqual([
        'Fifth branch prompt',
        'Sixth continuation prompt'
      ])

      const restoredAfterBranch = await service.request({ action: 'read', conversationId })
      if (!restoredAfterBranch.ok || !restoredAfterBranch.conversation)
        throw new Error('Expected Conversation')
      expect(restoredAfterBranch.conversation.turns.map(({ id }) => id)).toEqual([
        turn1.id,
        turn2.id,
        turn3.id,
        turn4.id
      ])
      expect(restoredAfterBranch.conversation.earlierAttempts).toHaveLength(1)

      // Next Turn after restore replays Turns 1-4 and excludes Turns 5-6.
      await sendCompletedTurn(service, { conversationId, prompt: 'Seventh after restore' })
      const postRestorePrompt = promptTextOf(runtime.startCalls.at(-1)!)
      expect(postRestorePrompt).toContain('First question')
      expect(postRestorePrompt).toContain('Fourth question')
      expect(postRestorePrompt).toContain('Seventh after restore')
      expect(postRestorePrompt).not.toContain('Fifth branch prompt')
      expect(postRestorePrompt).not.toContain('Sixth continuation prompt')
    } finally {
      await service?.flush()
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  test('persists attempts and replay flag across an application restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-rewind-restart-'))
    const projectId = crypto.randomUUID()
    const runtime1 = createFakeRuntime()
    let restarted: ReturnType<typeof createConversationService> | undefined
    try {
      const first = await createServiceFixture({ directory, projectId, runtime: runtime1 })
      const conversationId = await sendCompletedTurn(first.service, { projectId, prompt: 'Alpha' })
      await sendCompletedTurn(first.service, { conversationId, prompt: 'Beta' })
      await sendCompletedTurn(first.service, { conversationId, prompt: 'Gamma' })
      await sendCompletedTurn(first.service, { conversationId, prompt: 'Delta' })

      const before = await first.service.request({ action: 'read', conversationId })
      if (!before.ok || !before.conversation) throw new Error('Expected Conversation')
      const [, turn2, turn3, turn4] = before.conversation.turns
      await first.service.rewind(conversationId, turn2.id)
      await first.service.flush()

      // Simulate restart with a fresh PersistenceService and ConversationService.
      const runtime2 = createFakeRuntime()
      restarted = createConversationService({
        persistence: new PersistenceService(directory),
        executionDirectory: async () => directory,
        connect: async () => ({ process: runtime2.process, model: 'test-model' })
      })
      expect((await restarted.load()).ok).toBe(true)

      const loaded = await restarted.request({ action: 'read', conversationId })
      if (!loaded.ok || !loaded.conversation) throw new Error('Expected Conversation after restart')
      expect(loaded.conversation.turns.map(({ prompt }) => prompt)).toEqual(['Alpha', 'Beta'])
      expect(loaded.conversation.earlierAttempts).toHaveLength(1)
      expect(loaded.conversation.earlierAttempts[0].afterTurnId).toBe(turn2.id)
      expect(loaded.conversation.earlierAttempts[0].turns.map(({ id }) => id)).toEqual([
        turn3.id,
        turn4.id
      ])
      expect(loaded.conversation.provider.replayHistory).toBe(true)

      // Next Turn after restart still replays only Alpha and Beta in a new provider thread.
      await sendCompletedTurn(restarted, { conversationId, prompt: 'After restart' })
      expect(runtime2.openCalls[0].threadId).toBeUndefined()
      const replayed = promptTextOf(runtime2.startCalls[0])
      expect(replayed).toContain('Alpha')
      expect(replayed).toContain('Beta')
      expect(replayed).toContain('After restart')
      expect(replayed).not.toContain('Gamma')
      expect(replayed).not.toContain('Delta')
    } finally {
      await restarted?.flush()
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  test('refuses rewind and restore while a Turn is active or the Conversation is changing', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-rewind-refuse-'))
    const projectId = crypto.randomUUID()
    const runtime = createFakeRuntime()
    let service: ReturnType<typeof createConversationService> | undefined
    try {
      ;({ service } = await createServiceFixture({ directory, projectId, runtime }))
      const conversationId = await sendCompletedTurn(service, { projectId, prompt: 'One' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Two' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Three' })

      const initial = await service.request({ action: 'read', conversationId })
      if (!initial.ok || !initial.conversation) throw new Error('Expected Conversation')
      const [turn1, turn2] = initial.conversation.turns
      const attempt = await service.rewind(conversationId, turn2.id)
      expect(attempt).not.toBeNull()

      // Hold a Turn active.
      runtime.holdNextTurn()
      const sending = await service.request({ action: 'send', conversationId, prompt: 'Working' })
      expect(sending.ok).toBe(true)

      expect(service.canRewind(conversationId, turn1.id).ok).toBe(false)
      expect(service.canRestoreAttempt(conversationId, attempt!.id).ok).toBe(false)
      await expect(service.rewind(conversationId, turn1.id)).rejects.toThrow(/active/i)
      await expect(service.restoreAttempt(conversationId, attempt!.id)).rejects.toThrow(/active/i)

      // State is completely unchanged by refused calls.
      const duringActive = await service.request({ action: 'read', conversationId })
      if (!duringActive.ok || !duringActive.conversation) throw new Error('Expected Conversation')
      expect(duringActive.conversation.turns).toHaveLength(3)
      expect(duringActive.conversation.earlierAttempts).toHaveLength(1)

      runtime.completeLatestTurn('Done working')
      await waitFor(async () => {
        const read = await service.request({ action: 'read', conversationId })
        return read.ok && read.conversation?.status === 'completed'
      })

      // Refuse while Conversation is locked as changing (`whileIdle`).
      await service.whileIdle([conversationId], 'Busy', async () => {
        expect(service.canRewind(conversationId, turn1.id).ok).toBe(false)
        expect(service.canRestoreAttempt(conversationId, attempt!.id).ok).toBe(false)
        await expect(service.rewind(conversationId, turn1.id)).rejects.toThrow(/changing/i)
        await expect(service.restoreAttempt(conversationId, attempt!.id)).rejects.toThrow(
          /changing/i
        )
      })
    } finally {
      await service?.flush()
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  test('uses verified native thread rewind when the runtime supports it and leaves state intact on failure', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-rewind-native-'))
    const projectId = crypto.randomUUID()
    let failNative = true
    const runtime = createFakeRuntime({
      nativeRewind: async () => {
        if (failNative) throw new Error('Native rewind rejected')
      }
    })
    let service: ReturnType<typeof createConversationService> | undefined
    try {
      ;({ service } = await createServiceFixture({ directory, projectId, runtime }))
      const conversationId = await sendCompletedTurn(service, { projectId, prompt: 'First' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Second' })
      await sendCompletedTurn(service, { conversationId, prompt: 'Third' })

      const before = await service.request({ action: 'read', conversationId })
      if (!before.ok || !before.conversation) throw new Error('Expected Conversation')
      const [turn1] = before.conversation.turns
      const originalThreadId = before.conversation.provider.threadId
      expect(originalThreadId).toBeTruthy()

      expect(service.canRewind(conversationId, turn1.id, { process: runtime.process })).toEqual({
        ok: true,
        mode: 'native',
        movedTurnCount: 2
      })

      // If native rewind fails, nothing changes.
      await expect(
        service.rewind(conversationId, turn1.id, { process: runtime.process })
      ).rejects.toThrow('Native rewind rejected')
      const afterFail = await service.request({ action: 'read', conversationId })
      if (!afterFail.ok || !afterFail.conversation) throw new Error('Expected Conversation')
      expect(afterFail.conversation.turns).toHaveLength(3)
      expect(afterFail.conversation.earlierAttempts).toHaveLength(0)

      // When native rewind succeeds, the existing provider thread is kept without replayHistory.
      failNative = false
      await service.rewind(conversationId, turn1.id, { process: runtime.process })
      expect(runtime.rewindCalls.at(-1)).toEqual({ threadId: originalThreadId, keepTurnCount: 1 })
      const afterSuccess = await service.request({ action: 'read', conversationId })
      if (!afterSuccess.ok || !afterSuccess.conversation) throw new Error('Expected Conversation')
      expect(afterSuccess.conversation.turns).toHaveLength(1)
      expect(afterSuccess.conversation.earlierAttempts).toHaveLength(1)
      expect(afterSuccess.conversation.provider).toEqual({
        threadId: originalThreadId,
        turnId: null
      })
    } finally {
      await service?.flush()
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  test('searches earlier attempts with marker, keeps old attachments readable, isolates summaries, preserves lost-session recovery, and deletes attachments with Conversation', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-rewind-meta-'))
    const projectId = crypto.randomUUID()
    const runtime = createFakeRuntime()
    let service: ReturnType<typeof createConversationService> | undefined
    try {
      ;({ service } = await createServiceFixture({ directory, projectId, runtime }))
      const conversationId = await sendCompletedTurn(service, {
        projectId,
        prompt: 'Active keyword pineapple'
      })
      const attachmentData = Buffer.from('archived file body', 'utf8').toString('base64')
      await sendCompletedTurn(service, {
        conversationId,
        prompt: 'Archived keyword kumquat',
        attachments: [{ name: 'notes.txt', mimeType: 'text/plain', data: attachmentData }]
      })
      // Make Turn 3 fail so we verify summary/status uses only active Turns after rewind.
      runtime.holdNextTurn()
      await service.request({ action: 'send', conversationId, prompt: 'Broken turn' })
      runtime.completeLatestTurn('', 'failed')
      await waitFor(async () => {
        const read = await service.request({ action: 'read', conversationId })
        return read.ok && read.conversation?.status === 'failed'
      })

      const before = await service.request({ action: 'read', conversationId })
      if (!before.ok || !before.conversation) throw new Error('Expected Conversation')
      const [turn1, turn2] = before.conversation.turns

      await service.rewind(conversationId, turn1.id)

      // Summary (unread latestMessageId & status) uses only active Turns.
      const listed = await service.request({ action: 'list', projectId })
      if (!listed.ok) throw new Error(listed.error)
      expect(listed.conversations[0].status).toBe('completed')
      expect(listed.conversations[0].latestMessageId).toBe(turn1.messages.at(-1)!.id)

      // Search finds messages in earlier attempts and marks them.
      const archivedSearch = await service.request({
        action: 'search',
        query: 'kumquat',
        fuzzy: false
      })
      if (!archivedSearch.ok) throw new Error(archivedSearch.error)
      expect(archivedSearch.matches).toEqual([
        expect.objectContaining({ id: conversationId, earlierAttempt: true })
      ])

      // Active match is not marked as Earlier attempt.
      const activeSearch = await service.request({
        action: 'search',
        query: 'pineapple',
        fuzzy: false
      })
      if (!activeSearch.ok) throw new Error(activeSearch.error)
      expect(activeSearch.matches).toHaveLength(1)
      expect(activeSearch.matches[0].id).toBe(conversationId)
      expect(activeSearch.matches[0].earlierAttempt).toBeUndefined()

      // Attachment from the moved Turn stays on disk and readable.
      const attachmentReply = await service.request({
        action: 'readAttachment',
        conversationId,
        turnId: turn2.id,
        index: 0
      })
      expect(attachmentReply).toEqual({
        ok: true,
        attachment: { name: 'notes.txt', mimeType: 'text/plain', data: attachmentData }
      })

      // After establishing a new session, lost-session recovery still works and excludes earlier attempts.
      await sendCompletedTurn(service, { conversationId, prompt: 'Fresh active turn' })
      runtime.failNextResume()
      await sendCompletedTurn(service, { conversationId, prompt: 'After lost session' })
      const lostPrompt = promptTextOf(runtime.startCalls.at(-1)!)
      expect(lostPrompt).toContain('The provider session was lost')
      expect(lostPrompt).toContain('Active keyword pineapple')
      expect(lostPrompt).toContain('Fresh active turn')
      expect(lostPrompt).not.toContain('Archived keyword kumquat')

      // Deleting the Conversation deletes its attempts and attachment directory on disk.
      const attachmentDir = join(directory, 'attachments', conversationId)
      expect(existsSync(attachmentDir)).toBe(true)
      const deleted = await service.request({ action: 'delete', conversationId })
      expect(deleted).toEqual({ ok: true })
      expect(existsSync(attachmentDir)).toBe(false)
    } finally {
      await service?.flush()
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
