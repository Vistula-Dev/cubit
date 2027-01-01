import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  conversationRecordSchema,
  type Conversation,
  type ConversationRecord,
  type ConversationTurnRecord
} from '../../../src/shared/conversations.ts'
import type { Idea } from '../../../src/shared/ideas/ideas.ts'
import type {
  OpenThreadRequest,
  StartTurnRequest
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import {
  tokenReading,
  unknownTokens,
  type ThreadContext
} from '../../../src/main/providers/threadContext.ts'
import {
  estimateTextTokens,
  isContinuationRequiredError,
  unknownThreadContext
} from '../../../src/main/conversations/CompactionPolicy.ts'
import { toRecord } from '../../../src/main/conversations/conversationRecords.ts'
import { contextFile, handoffPrompt } from '../../../src/main/conversations/continuationRecords.ts'
import { ideaConversationContext } from '../../../src/main/conversations/prompts/ideaConversationPrompt.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import {
  completeCurrentTurn,
  createFakeRuntime,
  existingRecord,
  makeTurnRequest
} from '../../support/fakeRuntime.ts'

function turnOf(
  user: string,
  assistant: string,
  extra: Partial<ConversationTurnRecord> = {}
): ConversationTurnRecord {
  const [template] = existingRecord().turns
  return {
    ...template,
    id: randomUUID(),
    messages: [
      { ...template.messages[0], id: randomUUID(), content: user },
      { ...template.messages[1], id: randomUUID(), content: assistant }
    ],
    ...extra
  }
}

test('stage handoff retains steered messages and their saved attachment paths', () => {
  const turn = turnOf('Opening', 'Response', { promptOrigin: 'injected' })
  const message = {
    ...turn.messages[0],
    id: randomUUID(),
    content: 'Correction',
    attachmentNames: ['note.txt']
  }
  turn.messages.push(message)
  const prompt = handoffPrompt({
    conversationId: randomUUID(),
    turns: [turn],
    stage: 'Current stage',
    attachmentPaths: new Map([[message.id, ['saved/note.txt']]]),
    request: 'Continue',
    freeTokens: null,
    revision: null
  })
  assert.ok(!prompt.includes('Opening'))
  assert.ok(prompt.includes('Correction'))
  assert.ok(prompt.includes('saved/note.txt'))
})

const recordWith = (...turns: ConversationTurnRecord[]): ConversationRecord => ({
  ...existingRecord(),
  turns
})

const saved = (conversation: RuntimeConversation): ConversationRecord =>
  conversationRecordSchema.parse(JSON.parse(JSON.stringify(toRecord(conversation.projection()))))

function loseThread({ threadId }: OpenThreadRequest): { id: string } {
  if (threadId === 'thread-1') throw new Error('Thread not found')
  return { id: threadId ?? 'thread-new' }
}

const promptOf = ({ input }: StartTurnRequest): string =>
  input.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('')

const recordsOf = (text: string): Array<Record<string, unknown>> =>
  text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))

const capacity = (tokens: number, used = unknownTokens): ThreadContext => ({
  ...unknownThreadContext,
  maximum: tokenReading(tokens),
  used,
  compaction: { automatic: 'unsupported', manual: 'unsupported', background: 'unsupported' }
})

test('a lost session keeps early decisions and whole records, and makes the rest readable during the Turn', async () => {
  const oversized = '🧭é漢'.repeat(60_000)
  const record = recordWith(
    turnOf('Decision: never use Redis', 'Understood'),
    turnOf('Summarize the log', oversized),
    turnOf('Correction: SQLite, not Postgres', 'Changed', {
      status: 'failed',
      error: 'Build is blocked by a missing key',
      attachmentNames: ['schema.png'],
      attachmentMimeTypes: ['image/png']
    })
  )
  const runtime = createFakeRuntime({ openThread: loseThread })
  const conversation = new RuntimeConversation(null, () => {}, record)
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Go on', permission: 'restricted' }))

  assert.equal(runtime.startCalls.length, 1)
  assert.equal(runtime.startCalls[0].sandbox, 'read-only')
  const prompt = promptOf(runtime.startCalls[0])
  const records = recordsOf(prompt)
  assert.deepEqual(
    records.map(({ content }) => content),
    [
      'Decision: never use Redis',
      'Understood',
      'Summarize the log',
      'Correction: SQLite, not Postgres',
      'Changed'
    ]
  )
  assert.equal(records[0].message, record.turns[0].messages[0].id)
  assert.equal(records[3].error, 'Build is blocked by a missing key')
  assert.deepEqual(records[3].attachments, [{ name: 'schema.png' }])
  assert.ok(prompt.endsWith('Current request:\nGo on'))
  assert.match(prompt, /1 older or larger records did not fit/)

  const path = contextFile(conversation.id)
  assert.ok(prompt.includes(JSON.stringify(path)))
  const retained = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(retained.turns[1].messages[1].content, oversized)

  completeCurrentTurn(runtime, 'thread-new', 'turn-1')
  await conversation.whenFinished()
  assert.equal(existsSync(path), false)
  assert.equal(conversation.projection().turns.at(-1)?.prompt, 'Go on')

  // The new session still knows this path, and gets no second handoff.
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Next' }))
  assert.equal(promptOf(runtime.startCalls[1]), 'Next')
  assert.equal(runtime.startCalls[1].threadId, 'thread-new')
  assert.equal(existsSync(path), true)
  completeCurrentTurn(runtime, 'thread-new', 'turn-2')
  await conversation.whenFinished()
  conversation.dispose()
})

test('a session lost after a reset does not learn what came before the reset', async () => {
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => {
      if (threadId === 'reset') throw new Error('Thread not found')
      return { id: runtime.openCalls.length === 1 ? 'reset' : 'replacement' }
    }
  })
  const conversation = new RuntimeConversation(
    null,
    () => {},
    recordWith(turnOf('Before the reset', 'Old answer'))
  )
  await conversation.send(makeTurnRequest(runtime, { prompt: 'New attempt', newAttempt: true }))
  assert.equal(promptOf(runtime.startCalls[0]), 'New attempt')
  completeCurrentTurn(runtime, 'reset', 'turn-1', 'New answer')
  await conversation.whenFinished()

  const restored = new RuntimeConversation(null, () => {}, saved(conversation))
  conversation.dispose()
  await restored.send(makeTurnRequest(runtime, { prompt: 'Continue' }))
  const prompt = promptOf(runtime.startCalls[1])
  assert.deepEqual(
    recordsOf(prompt).map(({ content }) => content),
    ['New attempt', 'New answer']
  )
  assert.doesNotMatch(await readFile(contextFile(restored.id), 'utf8'), /Before the reset/)
  completeCurrentTurn(runtime, 'replacement', 'turn-2')
  await restored.whenFinished()
  restored.dispose()
})

test('a handoff fits the capacity of its model', async () => {
  const included: number[] = []
  for (const tokens of [4_000, 40_000]) {
    const turns = Array.from({ length: 40 }, (_, index) => turnOf(`Ask ${index}`, 'x'.repeat(900)))
    const runtime = createFakeRuntime({ openThread: loseThread, context: capacity(tokens) })
    const conversation = new RuntimeConversation(null, () => {}, recordWith(...turns))
    await conversation.send(makeTurnRequest(runtime))
    const prompt = promptOf(runtime.startCalls[0])
    assert.ok(estimateTextTokens(prompt) < tokens * 0.75)
    included.push(recordsOf(prompt).length)
    completeCurrentTurn(runtime, 'thread-new', 'turn-1')
    await conversation.whenFinished()
    conversation.dispose()
  }
  assert.ok(included[0] < included[1])
})

test('optional records cannot crowd out the opening brief', async () => {
  const brief = 'req '.repeat(2050)
  const reply = 'opt '.repeat(1150)
  const runtime = createFakeRuntime({ openThread: loseThread, context: capacity(5_000) })
  const conversation = new RuntimeConversation(
    null,
    () => {},
    recordWith(turnOf(brief, reply, { promptOrigin: 'injected' }))
  )
  await conversation.send(makeTurnRequest(runtime))
  const prompt = promptOf(runtime.startCalls[0])
  assert.ok(prompt.includes(brief))
  assert.ok(!prompt.includes(reply))
  completeCurrentTurn(runtime, 'thread-new', 'turn-1')
  await conversation.whenFinished()
  conversation.dispose()
})

test('recovery only hands off history from the current saved Run', async () => {
  const runId = randomUUID()
  const runtime = createFakeRuntime({ openThread: loseThread })
  const conversation = new RuntimeConversation(
    null,
    () => {},
    recordWith(
      turnOf('Previous Run', 'Old output', { runId: randomUUID() }),
      turnOf('Current Run', 'Current output', { runId })
    )
  )
  const target = { providerId: 'codex', modelId: 'test-model', effort: null } as const
  await conversation.send(makeTurnRequest(runtime, { run: { id: runId, target } }))
  const prompt = promptOf(runtime.startCalls[0])
  assert.ok(prompt.includes('Current Run'))
  assert.ok(!prompt.includes('Previous Run'))
  completeCurrentTurn(runtime, 'thread-new', 'turn-1')
  await conversation.whenFinished()
  conversation.dispose()
})

test('reports a recoverable reason and sends nothing if the accepted plan cannot fit', async () => {
  let tokens = 6_000
  const runtime = createFakeRuntime({ openThread: loseThread, context: () => capacity(tokens) })
  const conversation = new RuntimeConversation(
    null,
    () => {},
    recordWith(turnOf('Plan it', 'Planned', { implementationPlan: 'step '.repeat(5_000) }))
  )
  await assert.rejects(
    conversation.send(makeTurnRequest(runtime, { prompt: 'Build it' })),
    (error: unknown) => {
      assert.ok(isContinuationRequiredError(error))
      assert.equal(error.requirement.reason, 'oversized_handoff')
      assert.equal(error.requirement.freshSessionEligible, false)
      return true
    }
  )
  assert.equal(runtime.startCalls.length, 0)
  assert.equal(conversation.projection().turns.at(-1)?.prompt, 'Build it')

  // A larger model continues from the same records.
  tokens = 200_000
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Build it' }))
  assert.match(promptOf(runtime.startCalls[0]), /step step/)
  completeCurrentTurn(runtime, 'thread-new', 'turn-1')
  await conversation.whenFinished()
  conversation.dispose()
})

test('a full session without native compaction continues once in a new session', async () => {
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => ({ id: threadId ?? 'thread-new' }),
    context: ({ threadId }) =>
      threadId === 'thread-1' ? capacity(20_000, tokenReading(19_000)) : capacity(20_000)
  })
  const record = recordWith(turnOf('Decision: keep the API', 'Kept'))
  const conversation = new RuntimeConversation(null, () => {}, record)
  await conversation.send(makeTurnRequest(runtime, { prompt: 'Continue', permission: 'alwaysAsk' }))

  assert.equal(runtime.compactCalls.length, 0)
  assert.equal(runtime.startCalls.length, 1)
  assert.equal(runtime.startCalls[0].threadId, 'thread-new')
  assert.equal(runtime.startCalls[0].approvalPolicy, 'untrusted')
  assert.match(promptOf(runtime.startCalls[0]), /Decision: keep the API/)
  assert.equal(conversation.continuationRequirement, null)
  completeCurrentTurn(runtime, 'thread-new', 'turn-1')
  await conversation.whenFinished()
  assert.equal(conversation.id, record.id)
  assert.equal(conversation.projection().turns.length, 2)
  assert.equal(conversation.projection().turns.at(-1)?.status, 'completed')
  conversation.dispose()
})

test('an overflow that native compaction cannot relieve continues in a new session', async () => {
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => ({ id: threadId ?? 'thread-new' }),
    startTurn: ({ threadId }, { emit, startCalls }) => {
      const id = `turn-${startCalls.length}`
      if (threadId === 'thread-1')
        queueMicrotask(() =>
          emit({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { id, status: 'failed', error: { message: 'prompt is too long' } }
            }
          })
        )
      else setImmediate(() => completeCurrentTurn(runtime, threadId, id, 'Recovered'))
      return { id, status: 'inProgress' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {}, existingRecord())
  await conversation.send(makeTurnRequest(runtime))
  await conversation.whenFinished()
  assert.deepEqual(
    runtime.startCalls.map(({ threadId }) => threadId),
    ['thread-1', 'thread-1', 'thread-new']
  )
  assert.equal(conversation.projection().turns.length, 2)
  assert.equal(conversation.projection().turns.at(-1)?.assistantText, 'Recovered')
  assert.equal(conversation.lastFailureKind, null)
  conversation.dispose()
})

test('recovers a lost session reported after the resume Turn starts', async () => {
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => ({ id: threadId ?? 'thread-new' }),
    startTurn: ({ threadId }, { emit, startCalls }) => {
      const id = `turn-${startCalls.length}`
      if (threadId === 'thread-1')
        queueMicrotask(() =>
          emit({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { id, status: 'failed', error: { message: 'Claude Code session not found.' } }
            }
          })
        )
      else setImmediate(() => completeCurrentTurn(runtime, threadId, id, 'Recovered'))
      return { id, status: 'inProgress' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {}, existingRecord())
  await conversation.send(makeTurnRequest(runtime))
  await conversation.whenFinished()
  assert.deepEqual(
    runtime.startCalls.map(({ threadId }) => threadId),
    ['thread-1', 'thread-new']
  )
  assert.ok(promptOf(runtime.startCalls[1]).includes('Current request:'))
  assert.equal(conversation.projection().turns.at(-1)?.assistantText, 'Recovered')
  conversation.dispose()
})

test('an ambiguous send is not repeated, and its handoff survives a restart', async () => {
  let failing = true
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => {
      if (threadId === 'thread-1') throw new Error('Thread not found')
      return { id: `fresh-${runtime.openCalls.length}` }
    },
    startTurn: () => {
      if (failing) throw new Error('Connection reset')
      return { id: 'turn-ok', status: 'inProgress' }
    }
  })
  const conversation = new RuntimeConversation(
    null,
    () => {},
    recordWith(turnOf('Decision: use pnpm', 'Yes'))
  )
  await assert.rejects(conversation.send(makeTurnRequest(runtime, { prompt: 'Install' })))
  assert.equal(runtime.startCalls.length, 1)

  failing = false
  const restored = new RuntimeConversation(null, () => {}, saved(conversation))
  conversation.dispose()
  await restored.send(makeTurnRequest(runtime, { prompt: 'Install again' }))
  assert.equal(runtime.startCalls.length, 2)
  assert.notEqual(runtime.startCalls[1].threadId, runtime.startCalls[0].threadId)
  const records = recordsOf(promptOf(runtime.startCalls[1]))
  assert.deepEqual(
    records.map(({ content }) => content),
    ['Decision: use pnpm', 'Yes', 'Install']
  )
  assert.equal(records[2].status, 'failed')
  completeCurrentTurn(runtime, runtime.startCalls[1].threadId, 'turn-ok')
  await restored.whenFinished()
  restored.dispose()
})

test('connection, authentication, and transient resume failures keep the native session', async () => {
  let failure: 'connect' | 'open' | 'timeout' | undefined = 'connect'
  const runtime = createFakeRuntime({
    openThread: ({ threadId }) => {
      if (failure === 'open') throw new Error('401 Unauthorized')
      if (failure === 'timeout') throw new Error('Provider request timed out')
      return { id: threadId ?? 'unexpected' }
    }
  })
  const conversation = new RuntimeConversation(null, () => {}, existingRecord())
  const request = makeTurnRequest(runtime, {
    connect: async () => {
      if (failure === 'connect') throw new Error('Provider is offline')
      return { process: runtime.process, model: 'test-model' }
    }
  })
  await assert.rejects(conversation.send(request), /offline/)
  failure = 'open'
  await assert.rejects(conversation.send(request), /401/)
  failure = 'timeout'
  await assert.rejects(conversation.send(request), /timed out/)
  failure = undefined
  await conversation.send(request)
  assert.equal(runtime.startCalls[0].threadId, 'thread-1')
  assert.equal(promptOf(runtime.startCalls[0]), 'Continue work')
  completeCurrentTurn(runtime, 'thread-1', 'turn-1')
  await conversation.whenFinished()
  conversation.dispose()
})

test('nothing is sent if access is revoked or the repository changes meanwhile', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-continuation-'))
  const git = (...args: string[]): void => void execFileSync('git', args, { cwd, stdio: 'ignore' })
  const commit = (): void =>
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--allow-empty',
      '--no-verify',
      '-m',
      'Change'
    )
  try {
    git('init')
    commit()
    const revoke = (): void => {
      throw new Error('Access revoked')
    }
    for (const [change, message] of [
      [revoke, /revoked/],
      [commit, /repository changed/]
    ] as const) {
      const runtime = createFakeRuntime({ openThread: loseThread })
      const conversation = new RuntimeConversation(null, () => {}, existingRecord())
      let checks = 0
      await assert.rejects(
        conversation.send(
          makeTurnRequest(runtime, {
            cwd,
            // The first check passes before the handoff is built.
            validateContext: async () => {
              if (++checks > 1) change()
            }
          })
        ),
        message
      )
      assert.equal(checks, 2)
      assert.equal(runtime.startCalls.length, 0)
      assert.equal(existsSync(contextFile(conversation.id)), false)
      conversation.dispose()
    }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('an Idea keeps every agreement and leaves whole older messages readable', () => {
  const now = new Date().toISOString()
  const source = { conversationId: randomUUID(), turnId: randomUUID(), messageId: randomUUID() }
  const own = { ...existingRecord(), id: randomUUID() }
  const idea: Idea = {
    id: randomUUID(),
    title: 'Offline mode',
    objective: 'Work without a network',
    projectId: null,
    archived: false,
    conversationIds: [own.id, source.conversationId],
    findings: [
      { id: randomUUID(), text: 'Early: 🔒 encrypt', sources: [source], status: 'adopted' },
      { id: randomUUID(), text: 'Rejected idea', sources: [source], status: 'rejected' },
      { id: randomUUID(), text: 'y'.repeat(30_000), sources: [source], status: 'adopted' }
    ],
    questions: [{ id: randomUUID(), text: 'Which cipher?', blocking: true, answer: null }],
    revisions: [],
    createdAt: now,
    updatedAt: now
  }
  const project = (id: string, turns: ConversationTurnRecord[]): Conversation => ({
    ...existingRecord(),
    id,
    earlierAttempts: [],
    turns: turns.map((turn) => ({ ...turn, prompt: '', assistantText: '' }))
  })
  const related = [
    project(own.id, [turnOf('Own message', 'Own answer')]),
    project(source.conversationId, [
      ...Array.from({ length: 30 }, (_, index) => turnOf(`Related ${index}`, '漢'.repeat(500))),
      turnOf('Stopped message', 'Partial', { status: 'interrupted' })
    ])
  ]
  const { developerInstructions = '', evidence } = ideaConversationContext(idea, own, related)
  const records = recordsOf(developerInstructions)
  assert.deepEqual(
    records.flatMap(({ adoptedDecision, text }) => (adoptedDecision ? [text] : [])),
    ['Early: 🔒 encrypt', 'y'.repeat(30_000)]
  )
  assert.ok(records.some(({ text }) => text === 'Which cipher?'))
  assert.ok(records.some(({ content }) => content === 'Related 29'))
  assert.ok(!records.some(({ content }) => content === 'Related 0'))
  assert.doesNotMatch(developerInstructions, /Own message|Rejected idea|Stopped message/)
  assert.ok(developerInstructions.includes(JSON.stringify(contextFile(own.id))))
  assert.deepEqual(
    evidence?.conversations.map(({ id, turns }) => [id, turns.length]),
    [[source.conversationId, 30]]
  )

  // The narrow contexts must not mention or write what they leave out.
  const unimportant = { id: randomUUID(), text: '漢'.repeat(30_000), blocking: false, answer: null }
  const narrow = ideaConversationContext(
    { ...idea, questions: [unimportant] },
    { ...own, discussionContext: { mode: 'decisionsOnly', project: true, questions: true } },
    related
  )
  assert.deepEqual(narrow.evidence, { questions: [unimportant], conversations: [] })
  const independent = ideaConversationContext(
    idea,
    { ...own, discussionContext: { mode: 'independent', project: true } },
    related
  )
  assert.equal(independent.evidence, undefined)
  assert.doesNotMatch(
    independent.developerInstructions ?? '',
    /left out|Offline mode|Related|encrypt|cipher/
  )
})
