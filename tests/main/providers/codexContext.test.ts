import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import test, { type TestContext } from 'node:test'
import type { CodexProcess } from '../../../src/main/providers/codex/CodexProcess.ts'
import { compactionUpdatedSchema } from '../../../src/main/providers/threadContext.ts'
import { recordCompactions } from '../../support/recordCompactions.ts'
import { startFakeCodex } from '../../support/startFakeCodex.ts'

const cwd = tmpdir()
const request = { threadId: 'thread', cwd }
const measured = (tokens: number, quality = 'reported'): object => ({
  status: 'measured',
  tokens,
  quality
})

async function open(context: TestContext, mode = 'full'): Promise<CodexProcess> {
  const codex = startFakeCodex('codexContext', cwd, {
    env: { ...process.env, CONTEXT_MODE: mode }
  })
  context.after(() => codex.stop())
  await codex.initialize(new AbortController().signal)
  await codex.openThread({ cwd, sandbox: 'read-only', approvalPolicy: 'never', model: 'gpt' })
  return codex
}

async function runTurn(codex: CodexProcess, text: string, model?: string): Promise<void> {
  const finished = new Promise<void>((resolve) => {
    codex.onMessage((message) => {
      if ((message as { method: string }).method === 'turn/completed') resolve()
    })
  })
  await codex.startTurn({ ...request, model, input: [{ type: 'text', text }] })
  await finished
}

test('Codex reports each context size apart from the others', async (context) => {
  const codex = await open(context)
  assert.deepEqual(await codex.readContext(request), {
    maximum: { status: 'unknown' },
    configured: measured(100_000),
    threshold: measured(80_000, 'estimated'),
    used: { status: 'unknown' },
    compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
  })
  await runTurn(codex, 'Go')
  assert.deepEqual((await codex.readContext(request)).used, measured(5020))
  const [model] = await codex.listModels(new AbortController().signal)
  assert.equal(model.capabilities?.configuredContextTokens, 100_000)
  assert.equal(model.capabilities?.maxContextTokens, null)
})

test('Codex forgets the usage of another model or session', async (context) => {
  const codex = await open(context)
  await runTurn(codex, 'Go')
  const unknown = { status: 'unknown' }
  assert.deepEqual((await codex.readContext({ ...request, model: 'other' })).used, unknown)
  assert.deepEqual((await codex.readContext({ ...request, model: 'gpt' })).used, measured(5020))
  await codex.openThread({
    threadId: 'thread',
    cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: 'gpt'
  })
  assert.deepEqual((await codex.readContext(request)).used, unknown)
})

test('Codex without metadata or manual compaction stays usable', async (context) => {
  const codex = await open(context, 'partial')
  await runTurn(codex, 'Go')
  const before = await codex.readContext(request)
  assert.deepEqual(before.maximum, { status: 'unknown' })
  assert.deepEqual(before.configured, { status: 'unknown' })
  assert.deepEqual(before.used, measured(5020))
  assert.deepEqual(await codex.compactThread(request), { status: 'unsupported' })
  assert.equal(codex.busy, false)
  // Codex named the request as one it does not know, so its absence is certain from now on.
  assert.equal((await codex.readContext(request)).compaction.manual, 'unsupported')
  await runTurn(codex, 'Go on')
})

test('separate Codex accounts do not share what they learned', async (context) => {
  const [first, second] = await Promise.all([open(context), open(context, 'partial')])
  await runTurn(first, 'Go')
  await second.compactThread(request)
  assert.deepEqual((await first.readContext(request)).used, measured(5020))
  assert.deepEqual((await second.readContext(request)).used, { status: 'unknown' })
  assert.equal((await first.readContext(request)).compaction.manual, 'supported')
})

test('Codex compacts on request and by itself', async (context) => {
  const codex = await open(context)
  const updates = recordCompactions(codex)
  await runTurn(codex, 'overflow')
  const compacting = codex.compactThread(request)
  assert.equal(codex.busy, true)
  await assert.rejects(codex.startTurn({ ...request, input: [] }), /compacting/)
  assert.deepEqual(await compacting, { status: 'completed' })
  assert.equal(codex.busy, false)
  assert.deepEqual((await codex.readContext(request)).used, measured(2000))
  assert.deepEqual(
    updates.map(({ trigger, status }) => [trigger, status]),
    [
      ['automatic', 'started'],
      ['automatic', 'completed'],
      ['manual', 'started'],
      ['manual', 'completed']
    ]
  )
})

test('a Codex compaction that breaks off reports why', async (context) => {
  const failing = await open(context, 'fail')
  const updates = recordCompactions(failing)
  assert.deepEqual(await failing.compactThread(request), {
    status: 'failed',
    message: 'Summary failed'
  })
  assert.equal(updates.at(-1)?.message, 'Summary failed')

  const hanging = await open(context, 'hang')
  const controller = new AbortController()
  hanging.onMessage((message) => {
    if (compactionUpdatedSchema.safeParse(message).success) controller.abort()
  })
  assert.deepEqual(await hanging.compactThread(request, controller.signal), {
    status: 'cancelled'
  })
  assert.equal(hanging.busy, false)

  const exiting = await open(context, 'exit')
  assert.equal((await exiting.compactThread(request)).status, 'failed')
})
