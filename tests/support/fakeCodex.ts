import { createInterface } from 'node:readline'

type Fields = Record<string, unknown>

export interface FakeInput {
  type: string
  text?: string
  name?: string
  path?: string
}

export interface FakeThreadParams {
  threadId: string
  cwd: string
  sandbox: string
  approvalPolicy: string
  developerInstructions: string
  serviceName?: string
  [field: string]: unknown
}

export interface FakeTurnParams {
  threadId: string
  input: FakeInput[]
  model?: string
  effort?: string
  approvalPolicy: string
  sandboxPolicy: { type: string; networkAccess?: boolean }
  outputSchema?: { properties?: Fields }
  responsesapiClientMetadata?: Fields
}

export interface FakeSkill {
  name: string
  description: string
  path: string
  scope: 'repo' | 'user'
  enabled: boolean
  userInvocable?: boolean
}

export interface FakeSteerParams {
  threadId: string
  expectedTurnId: string
  input: FakeInput[]
}

interface IncomingMessage {
  id?: string | number
  method?: string
  params?: unknown
  result?: { decision?: string; action?: string; content?: Fields | null }
}

/** What one suite's fake does beyond the protocol. Throw a `FakeRefusal` to answer with an error. */
export interface FakeCodexScenario {
  skills?: (cwd: string, params: { forceReload?: boolean }) => FakeSkill[]
  /** Checks a new thread and may choose its id. */
  startThread?: (params: FakeThreadParams) => string | void
  /** Checks a resumed thread. Without it every session is lost. */
  resumeThread?: (params: FakeThreadParams) => void
  /** Checks a Turn before the server accepts it. */
  acceptTurn?: (turn: FakeTurn) => void
  runTurn: (turn: FakeTurn) => void
  /** Takes input for the running Turn. Without it this Codex is too old to know the request. */
  steerTurn?: (params: FakeSteerParams) => void
  interruptTurn?: (turn: { threadId: string; turnId: string }) => void
  /** Receives the client's answer to a request that a Turn made. */
  answered?: (id: string | number, result: NonNullable<IncomingMessage['result']>) => void
  /** Answers methods that only this suite needs. */
  methods?: Record<string, () => unknown>
}

export class FakeRefusal extends Error {
  readonly code: number

  constructor(message: string, code = -1) {
    super(message)
    this.code = code
  }
}

export function send(message: Fields): void {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

/** One Turn of the fake server, with the notifications that a real server sends during it. */
export class FakeTurn {
  readonly id: string
  readonly number: number
  readonly params: FakeTurnParams

  constructor(number: number, params: FakeTurnParams) {
    this.id = `provider-turn-${number}`
    this.number = number
    this.params = params
  }

  get prompt(): string {
    return this.params.input.find((item) => item.type === 'text')?.text ?? ''
  }

  notify(method: string, fields: Fields): void {
    send({ method, params: { threadId: this.params.threadId, turnId: this.id, ...fields } })
  }

  /** Asks the client for something, such as an approval. */
  ask(id: string, method: string, fields: Fields): void {
    send({ id, method, params: { threadId: this.params.threadId, turnId: this.id, ...fields } })
  }

  delta(delta: unknown, itemId = 'answer'): void {
    this.notify('item/agentMessage/delta', { itemId, delta })
  }

  completeItem(item: Fields): void {
    this.notify('item/completed', { item })
  }

  answer(text: string, fields: Fields = {}): void {
    this.completeItem({ type: 'agentMessage', id: 'answer', text, ...fields })
  }

  finish(status: 'completed' | 'failed' | 'interrupted' = 'completed'): void {
    send({
      method: 'turn/completed',
      params: { threadId: this.params.threadId, turn: { id: this.id, status } }
    })
  }
}

const missingMethod = -32601

/** Speaks the Codex app-server protocol on standard input and output for one scenario. */
export function serveFakeCodex(scenario: FakeCodexScenario): void {
  let threads = 0
  let turns = 0
  const methods: Record<string, (params: never) => unknown> = {
    initialize: () => ({ userAgent: 'fake-codex/1.0' }),
    'plugin/read': () => {
      throw new FakeRefusal('Not installed', missingMethod)
    },
    'experimentalFeature/list': () => ({ data: [], nextCursor: null }),
    'skills/list': (params: { cwds: string[]; forceReload?: boolean }) => {
      const cwd = params.cwds[0]
      return { data: [{ cwd, skills: scenario.skills?.(cwd, params) ?? [], errors: [] }] }
    },
    'thread/start': (params: FakeThreadParams) => {
      threads += 1
      const id = scenario.startThread?.(params) ?? `provider-thread-${threads}`
      const { cwd, model, modelProvider } = params
      return { thread: { id, cwd, model, modelProvider } }
    },
    'thread/resume': (params: FakeThreadParams) => {
      if (!scenario.resumeThread) throw new FakeRefusal('Session lost')
      scenario.resumeThread(params)
      return { thread: { id: params.threadId } }
    },
    'thread/unsubscribe': () => ({}),
    'turn/steer': (params: FakeSteerParams) => {
      if (!scenario.steerTurn)
        throw new FakeRefusal('Invalid request: unknown variant `turn/steer`', -32600)
      scenario.steerTurn(params)
      return { turnId: params.expectedTurnId }
    },
    'turn/interrupt': (params: { threadId: string; turnId: string }) => {
      scenario.interruptTurn?.(params)
      return {}
    },
    ...scenario.methods
  }

  const respond = (id: IncomingMessage['id'], answer: () => unknown): boolean => {
    try {
      send({ id, result: answer() })
      return true
    } catch (error) {
      if (!(error instanceof FakeRefusal)) throw error
      send({ id, error: { code: error.code, message: error.message } })
      return false
    }
  }
  const receive = (message: IncomingMessage): void => {
    const { id, method, params, result } = message
    if (!method) {
      if (id !== undefined && result) scenario.answered?.(id, result)
      return
    }
    if (method === 'turn/start') {
      const turn = new FakeTurn(++turns, params as FakeTurnParams)
      const accepted = respond(id, () => {
        scenario.acceptTurn?.(turn)
        return { turn: { id: turn.id, status: 'inProgress' } }
      })
      if (accepted) scenario.runTurn(turn)
      return
    }
    // Notifications need no answer, but Codex refuses a request that it does not know.
    if (id === undefined) return
    respond(id, () => {
      const answer = methods[method]
      if (!answer) throw new FakeRefusal(`Unknown method ${method}`, missingMethod)
      return answer(params as never)
    })
  }
  createInterface({ input: process.stdin }).on('line', (line) => {
    // One request's messages reach the client in one chunk, as a fast server may send them.
    process.stdout.cork()
    receive(JSON.parse(line) as IncomingMessage)
    process.stdout.uncork()
  })
}
