import { ActiveTurn } from '../../../src/main/conversations/ActiveTurn.ts'
import { ConversationSessions } from '../../../src/main/conversations/ConversationSessions.ts'
import { SavedState } from '../../../src/main/persistence/SavedState.ts'
import { runtimeMessageSchema } from '../../../src/main/providers/runtimeMessages.ts'
import { conversationTextMax } from '../../../src/shared/conversations.ts'
import { planningConversation } from '../../support/planningConversation.ts'
import { temporaryPersistence, removeTemporaryPersistence } from '../../support/persistence.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import type { Conversation, ConversationStreamEvent } from '../../../src/shared/conversations.ts'

afterAll(removeTemporaryPersistence)
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

function runtime(): {
  listeners: Set<RuntimeMessageListener>
  receive: (message: unknown) => void
  request: Parameters<RuntimeConversation['send']>[0]
} {
  const listeners = new Set<RuntimeMessageListener>()
  let thread = 0
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    openThread: async () => ({ id: thread++ === 0 ? 'thread' : String(thread) }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    interruptTurn: async () => {},
    closeThread: async () => {},
    listSkills: async () => [],
    supportsDelegation: async () => false,
    stop: async () => {},
    approve: () => {},
    decline: () => {},
    declineElicitation: () => {}
  }

  const receive = (message: unknown): void => {
    for (const listener of listeners) listener(message)
  }
  const request = {
    prompt: 'Hello',
    cwd: '/workspace',
    permission: 'restricted' as const,
    connect: async () => ({ process })
  }
  return { listeners, receive, request }
}

test('streams while a checkpoint is blocked and flushes the corrected final text', async () => {
  const { receive, request } = runtime()
  let release!: () => void
  let started!: () => void
  let blockNextSave = false
  const saving = new Promise<void>((resolve) => {
    started = resolve
  })
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  const snapshots: Conversation[] = []
  const events: ConversationStreamEvent[] = []
  const conversation = new RuntimeConversation(
    null,
    async (snapshot) => {
      snapshots.push(snapshot)
      if (blockNextSave) {
        blockNextSave = false
        started()
        await blocked
      }
    },
    undefined,
    null,
    (event) => events.push(event)
  )

  await conversation.send(request)
  const baselineSnapshots = snapshots.length
  blockNextSave = true

  const params = { threadId: 'thread', turnId: 'turn', itemId: 'answer' }
  receive({ method: 'item/agentMessage/delta', params: { ...params, delta: 'Hello' } })
  const checkpoint = conversation.flush()
  await saving
  receive({ method: 'item/agentMessage/delta', params: { ...params, delta: ' world' } })
  for (let index = 0; index < 300; index++)
    receive({ method: 'item/agentMessage/delta', params: { ...params, delta: '!' } })
  receive({
    method: 'item/completed',
    params: {
      threadId: 'thread',
      turnId: 'turn',
      item: { type: 'agentMessage', id: 'answer', text: 'Corrected' }
    }
  })
  expect(
    events.slice(0, 2).map(({ revision, append, text }) => ({ revision, append, text }))
  ).toEqual([
    { revision: 1, append: true, text: 'Hello' },
    { revision: 2, append: true, text: ' world' + '!'.repeat(300) }
  ])
  expect(events).toHaveLength(3)
  expect(events.at(-1)).toMatchObject({ revision: 3, append: false, text: 'Corrected' })
  expect(snapshots.length - baselineSnapshots).toBe(1)
  receive({
    method: 'turn/completed',
    params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } }
  })
  release()
  await checkpoint
  await conversation.flush()
  expect(snapshots.length - baselineSnapshots).toBeLessThanOrEqual(3)
  expect(snapshots.at(-1)?.turns.at(-1)).toMatchObject({
    assistantText: 'Corrected',
    status: 'completed'
  })
  conversation.dispose()
})

test('10,000 appends do not iterate previous items and corrections retain paragraph order', () => {
  const turn = new ActiveTurn(runtime().request)
  turn.writeAssistantText('a', 'first', true)
  const items = turn['assistantItems']
  const scans = [
    jest.spyOn(items, 'keys'),
    jest.spyOn(items, 'values'),
    jest.spyOn(items, Symbol.iterator)
  ]
  let text = ''
  for (let i = 0; i < 10_000; i++) text += turn.writeAssistantText('b', 'x', true)!.text
  for (const scan of scans) expect(scan).not.toHaveBeenCalled()
  expect(text).toBe('\n\n' + 'x'.repeat(10_000))
  expect(turn.writeAssistantText('a', '!', true)).toEqual({ append: false, text: 'first!' + text })
  expect(turn.writeAssistantText('b', 'end', false)).toEqual({
    append: false,
    text: 'first!\n\nend'
  })
  expect(turn.writeAssistantText('c', 'x'.repeat(conversationTextMax - 13), true)).toBeTruthy()
  expect(turn.writeAssistantText('c', '!', true)).toBeNull()
})

test('only the matching active thread parses a delta after 20 idle sessions', async () => {
  const { listeners, receive, request } = runtime()
  const sessions = Array.from({ length: 22 }, () => new RuntimeConversation(null, () => {}))
  for (const session of sessions) await session.send(request)
  for (const session of sessions.slice(0, 20)) {
    receive({
      method: 'turn/completed',
      params: {
        threadId: session.projection().provider.threadId,
        turn: { id: 'turn', status: 'completed' }
      }
    })
    await session.whenFinished()
  }
  expect(listeners.size).toBe(2)
  const parse = jest.spyOn(runtimeMessageSchema, 'safeParse')
  receive({
    method: 'item/agentMessage/delta',
    params: { threadId: '22', turnId: 'turn', itemId: 'a', delta: 'ok' }
  })
  expect(parse).toHaveBeenCalledTimes(1)
  expect(sessions.at(-1)?.finalAssistantText).toBe('ok')
  for (const session of sessions) session.dispose()
})

test('batches frames and tool updates independently of disk saves and restart checks', async () => {
  const persistence = temporaryPersistence()
  const store = new SavedState(persistence)
  jest.spyOn(store, 'state').mockResolvedValue(await store.state())
  const emit = jest.fn()
  const emitStream = jest.fn()
  const methodRestartAvailable = jest.fn(async () => false)
  const sessions = new ConversationSessions(
    {
      persistence,
      emit,
      emitStream,
      activeWorkChanged: () => {},
      defaultTarget: () => null
    },
    store,
    { changed: async () => {}, methodRestartAvailable }
  )
  const save = jest.spyOn(sessions, 'save').mockResolvedValue(undefined)
  const record = planningConversation({ id: 'item', projectId: 'project', name: 'Plan' })
  const session = sessions.create(record.projectId, record)
  const { receive, request } = runtime()
  jest.useFakeTimers()
  await session.send(request)
  save.mockClear()
  emit.mockClear()
  const params = { threadId: 'thread', turnId: 'turn' }
  for (let i = 0; i < 100; i++) {
    receive({ method: 'item/agentMessage/delta', params: { ...params, itemId: 'a', delta: 'x' } })
    receive({
      method: 'item/started',
      params: {
        ...params,
        item: { type: 'fileChange', id: String(i), status: 'inProgress', changes: [] }
      }
    })
  }
  expect(emitStream).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(33)
  expect(emitStream).toHaveBeenCalledTimes(1)
  expect(emitStream).toHaveBeenCalledWith(
    expect.objectContaining({ revision: 1, text: 'x'.repeat(100) })
  )
  await jest.advanceTimersByTimeAsync(167)
  expect(emit).toHaveBeenCalledTimes(1)
  expect(session.projection().turns[0].activities).toHaveLength(100)
  expect(save).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(800)
  expect(save).toHaveBeenCalledTimes(1)
  expect(emit).toHaveBeenCalledTimes(1)
  expect(methodRestartAvailable).not.toHaveBeenCalled()
  receive({ method: 'item/agentMessage/delta', params: { ...params, itemId: 'a', delta: '!' } })
  receive({
    method: 'turn/completed',
    params: { ...params, turn: { id: 'turn', status: 'interrupted' } }
  })
  await session.whenFinished()
  expect(emitStream).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 2, text: '!' }))
  expect(methodRestartAvailable).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: 'interrupted', streamRevision: 2 })
  )
})

test('ignores activity deltas once the saved detail is full', () => {
  const turn = new ActiveTurn(runtime().request)
  const method = 'item/commandExecution/outputDelta'
  const params = {
    threadId: 'thread',
    turnId: 'turn',
    itemId: 'shell',
    delta: 'x'.repeat(conversationTextMax)
  }
  expect(turn.appendActivity({ method, params })).toBe(true)
  expect(turn.appendActivity({ method, params: { ...params, delta: 'extra' } })).toBe(false)
  expect(turn.record.activities[0].detail).toBe(params.delta)
})

test('coalesces waiting changes before projecting the latest state', async () => {
  const gate = Promise.withResolvers<void>()
  const save = jest.fn(async (snapshot: Conversation) => {
    if (snapshot.title === 'first') await gate.promise
  })
  const session = new RuntimeConversation(null, save)
  const project = jest.spyOn(session, 'projection')
  const first = session.rename('first')
  await Promise.resolve()
  const changes = Array.from({ length: 100 }, (_, i) => session.rename(String(i)))
  expect(project).toHaveBeenCalledTimes(1)
  gate.resolve()
  await Promise.all([first, ...changes])
  expect(project).toHaveBeenCalledTimes(2)
  expect(save.mock.calls.at(-1)?.[0].title).toBe('99')
})
