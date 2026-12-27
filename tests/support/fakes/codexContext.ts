import { FakeRefusal, send, serveFakeCodex, type FakeTurn } from '../fakeCodex.ts'

const mode = process.env.CONTEXT_MODE
const threadId = 'thread'

const usage = (turnId: string, totalTokens: number): void =>
  send({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId,
      turnId,
      tokenUsage: {
        // The total covers the whole session, also what was compacted since.
        total: { totalTokens: 900_000 },
        last: { totalTokens },
        modelContextWindow: mode === 'partial' ? null : 95_000
      }
    }
  })
const compactionItem = (method: string, turnId: string): void =>
  send({
    method,
    params: { threadId, turnId, item: { type: 'contextCompaction', id: 'compaction' } }
  })
const finish = (turnId: string, status: string, error: unknown = null): void =>
  send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status, error } } })

function compact(): void {
  const turnId = 'compaction-turn'
  send({ method: 'turn/started', params: { threadId, turn: { id: turnId } } })
  compactionItem('item/started', turnId)
  if (mode === 'hang') return
  if (mode === 'exit') process.exit(1)
  if (mode === 'fail') return finish(turnId, 'failed', { message: 'Summary failed' })
  usage(turnId, 2000)
  compactionItem('item/completed', turnId)
  finish(turnId, 'completed')
}

/** Reports context sizes and compacts as Codex 0.180 does. */
serveFakeCodex({
  startThread: () => threadId,
  resumeThread: () => usage('earlier-turn', 70_000),
  runTurn(turn: FakeTurn) {
    usage(turn.id, 5020)
    if (turn.prompt === 'overflow') {
      compactionItem('item/started', turn.id)
      compactionItem('item/completed', turn.id)
    }
    turn.finish()
  },
  interruptTurn: ({ turnId }) => finish(turnId, 'interrupted'),
  methods: {
    'config/read': () => {
      if (mode === 'partial') throw new FakeRefusal('Unsupported')
      return {
        config: { model_context_window: 100_000, model_auto_compact_token_limit: 80_000 }
      }
    },
    'model/list': () => ({
      data: [{ model: 'gpt', displayName: 'GPT', supportedReasoningEfforts: [] }]
    }),
    'thread/compact/start': () => {
      if (mode === 'partial')
        throw new FakeRefusal(
          'Invalid request: unknown variant `thread/compact/start`, expected one of `initialize`',
          -32600
        )
      if (mode !== 'silent') setImmediate(compact)
      return {}
    }
  }
})
