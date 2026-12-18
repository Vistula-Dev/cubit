import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import type { Conversation, ConversationStreamEvent } from '../../../src/shared/conversations.ts'

test('streams immediately while a checkpoint is blocked and flushes the corrected final text', async () => {
  let receive!: RuntimeMessageListener
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (listener) => {
      receive = listener
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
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

  await conversation.send({
    prompt: 'Hello',
    cwd: '/workspace',
    permission: 'restricted',
    connect: async () => ({ process })
  })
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
    { revision: 2, append: true, text: ' world' }
  ])
  expect(events).toHaveLength(303)
  expect(events.at(-1)).toMatchObject({ revision: 303, append: false, text: 'Corrected' })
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
