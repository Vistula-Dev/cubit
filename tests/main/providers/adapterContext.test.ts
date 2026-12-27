import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { AntigravityProcess } from '../../../src/main/providers/antigravity/AntigravityProcess.ts'
import { ClaudeCodeProcess } from '../../../src/main/providers/claudeCode/ClaudeCodeProcess.ts'
import { OpenCodeProcess } from '../../../src/main/providers/openCode/OpenCodeProcess.ts'
import type { RuntimeAdapter } from '../../../src/main/providers/RuntimeAdapter.ts'
import { measured, recordCompactions, runTurn } from '../../support/threadContext.ts'

// Replays what Claude Code 2.1.358 prints for a usage query, a prompt, and `/compact`.
const fakeClaude = `
const write = (value) => process.stdout.write(JSON.stringify(value) + '\\n')
const status = (fields) => write({ type: 'system', subtype: 'status', status: null, ...fields })
const result = (fields) => write({ type: 'result', subtype: 'success', is_error: false, result: '', ...fields })
const mode = process.argv[2]
const model = process.argv[process.argv.indexOf('--model') + 1]
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.request?.subtype === 'get_context_usage') {
    if (mode === 'exit') process.exit(1)
    if (!process.argv.includes('--no-session-persistence')) process.exit(1)
    const response = mode === 'partial'
      ? { subtype: 'error', request_id: message.request_id, error: 'Unsupported request' }
      : { subtype: 'success', request_id: message.request_id, response: model === 'haiku'
        ? { totalTokens: 700, maxTokens: 200000, rawMaxTokens: 200000, isAutoCompactEnabled: false, autoCompactThreshold: 167000 }
        : { totalTokens: 19394, maxTokens: 400000, rawMaxTokens: 1000000, isAutoCompactEnabled: true, autoCompactThreshold: 367000 } }
    return write({ type: 'control_response', response })
  }
  if (message.request?.subtype === 'interrupt') return result({ is_error: true, errors: ['aborted'] })
  const compacting = message.message.content[0].text === '/compact'
  if (!compacting && mode !== 'overflow') return result({})
  if (mode === 'empty') return result({})
  status({ status: 'compacting' })
  if (mode === 'hang') return
  if (mode === 'fail') {
    status({ compact_result: 'failed', compact_error: 'Summary failed' })
    return result({})
  }
  // Older versions only print the boundary.
  if (mode !== 'overflow') status({ compact_result: 'success' })
  write({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto' } })
  if (mode === 'late') return
  result({})
}).on('close', () => process.exit(0))
`

// Replays the ACP updates about context that OpenCode 1.19.6 and Antigravity send.
const fakeAcp = `
const mode = process.argv[2]
const write = (value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n')
const update = (value) => write({ method: 'session/update', params: { sessionId: 's1', update: value } })
let prompt
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  const answer = (result) => write({ id, result })
  if (method === 'initialize') return answer({ agentInfo: { version: mode === 'partial' ? '1.6.0' : '1.19.6' } })
  if (method === 'session/new') {
    if (mode === 'advertised') update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact' }] })
    return answer({ sessionId: 's1' })
  }
  if (method === 'session/cancel') return write({ id: prompt, result: { stopReason: 'cancelled' } })
  if (method !== 'session/prompt') return answer({})
  prompt = id
  const text = params.prompt.map((part) => part.text).join('')
  if (text === '/compact' && mode === 'fail') return write({ id, error: { code: -32603, message: 'secret' } })
  if (text === '/compact' && mode === 'hang') return
  if (mode !== 'partial') update({ sessionUpdate: 'usage_update', used: 5000, size: 32000 })
  answer({ stopReason: 'end_turn' })
})
`

type AdapterName = 'claude' | 'opencode' | 'antigravity'

interface OpenAdapter {
  runtime: RuntimeAdapter
  request: { threadId: string; cwd: string }
}

async function open(
  context: TestContext,
  name: AdapterName,
  mode = 'full',
  developerInstructions?: string
): Promise<OpenAdapter> {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-context-'))
  const script = join(cwd, 'agent.cjs')
  await writeFile(script, name === 'claude' ? fakeClaude : fakeAcp)
  const launch = { executable: process.execPath, args: [script, mode], env: process.env }
  const runtime =
    name === 'claude'
      ? new ClaudeCodeProcess({ ...launch, configDirectory: cwd, removeAgentCredits: () => false })
      : name === 'opencode'
        ? new OpenCodeProcess(launch)
        : new AntigravityProcess({ ...launch, homeDirectory: null })
  context.after(async () => {
    await runtime.stop()
    await rm(cwd, { recursive: true, force: true })
  })
  const { id: threadId } = await runtime.openThread({
    cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: 'opus',
    developerInstructions
  })
  return { runtime, request: { threadId, cwd } }
}

const unknown = { status: 'unknown' }
const unsupported = { status: 'unsupported' }

test('Claude Code reports the context of the session for the requested model', async (context) => {
  const { runtime, request } = await open(context, 'claude')
  assert.deepEqual(await runtime.readContext(request), {
    maximum: measured(1_000_000),
    configured: measured(400_000),
    threshold: measured(367_000),
    used: measured(19_394, 'estimated'),
    compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
  })
  const other = await runtime.readContext({ ...request, model: 'haiku' })
  assert.deepEqual(other.maximum, measured(200_000))
  assert.deepEqual(other.configured, unknown)
  // Without automatic compaction no threshold applies.
  assert.deepEqual(other.threshold, unsupported)
  assert.equal(other.compaction.automatic, 'unsupported')
})

test('Claude Code without a usage report leaves the context unknown', async (context) => {
  for (const mode of ['partial', 'exit']) {
    const { runtime, request } = await open(context, 'claude', mode)
    const { compaction, ...sizes } = await runtime.readContext(request)
    assert.deepEqual(sizes, {
      maximum: unknown,
      configured: unknown,
      threshold: unknown,
      used: unknown
    })
    assert.equal(compaction.automatic, 'unknown')
  }
})

test('Claude Code reports a compaction that it started by itself', async (context) => {
  const claude = await open(context, 'claude', 'overflow')
  const updates = recordCompactions(claude.runtime)
  await runTurn(claude.runtime, claude.request)
  assert.deepEqual(
    updates.map(({ trigger, status }) => [trigger, status]),
    [
      ['automatic', 'started'],
      ['automatic', 'completed']
    ]
  )
})

test('Claude Code only confirms a compaction that took place', async (context) => {
  const empty = await open(context, 'claude', 'empty')
  assert.equal((await empty.runtime.compactThread(empty.request)).status, 'failed')
  const failing = await open(context, 'claude', 'fail')
  assert.deepEqual(await failing.runtime.compactThread(failing.request), {
    status: 'failed',
    message: 'Summary failed'
  })
})

for (const name of ['opencode', 'antigravity'] as const)
  test(`${name} forgets the usage of another model or session`, async (context) => {
    const agent = await open(context, name)
    const { runtime, request } = agent
    assert.deepEqual((await runtime.readContext(request)).used, unknown)
    await runTurn(agent.runtime, agent.request)
    const { configured, threshold, maximum, used } = await runtime.readContext(request)
    assert.deepEqual([maximum, used], [measured(32_000), measured(5000)])
    assert.deepEqual([configured, threshold], [unsupported, unsupported])
    const other = await runtime.readContext({ ...request, model: 'other' })
    assert.deepEqual([other.maximum, other.used], [unknown, unknown])
    await runtime.closeThread(request.threadId)
    assert.deepEqual((await runtime.readContext(request)).used, unknown)
  })

test('ACP runtimes only compact on request when they are known to', async (context) => {
  for (const [name, mode, manual] of [
    ['opencode', 'full', 'supported'],
    ['opencode', 'partial', 'unknown'],
    ['antigravity', 'full', 'unknown'],
    ['antigravity', 'advertised', 'supported']
  ] as const) {
    const agent = await open(context, name, mode)
    await runTurn(agent.runtime, agent.request)
    const { compaction } = await agent.runtime.readContext(agent.request)
    assert.equal(compaction.manual, manual, `${name} ${mode}`)
    assert.deepEqual(await agent.runtime.compactThread(agent.request), {
      status: manual === 'supported' ? 'completed' : 'unsupported'
    })
  }
})

test('separate installations do not share what they reported', async (context) => {
  const [first, second] = await Promise.all([open(context, 'opencode'), open(context, 'opencode')])
  await runTurn(first.runtime, first.request)
  assert.equal(first.request.threadId, second.request.threadId)
  assert.deepEqual((await second.runtime.readContext(second.request)).used, unknown)
})

test('a compaction on request holds the Thread and outdates its usage', async (context) => {
  for (const name of ['claude', 'opencode'] as const) {
    const agent = await open(context, name)
    const { runtime, request } = agent
    const updates = recordCompactions(runtime)
    await runTurn(agent.runtime, agent.request)
    const compacting = runtime.compactThread(request)
    await assert.rejects(runtime.startTurn({ ...request, input: [] }), /active Turn/)
    assert.deepEqual(await compacting, { status: 'completed' })
    assert.equal(runtime.busy, false)
    assert.deepEqual(
      updates.map(({ trigger, status }) => [trigger, status]),
      [
        ['manual', 'started'],
        ['manual', 'completed']
      ]
    )
    // OpenCode reports the size of the summary request, which is not that of the new context.
    if (name === 'opencode') assert.deepEqual((await runtime.readContext(request)).used, unknown)
    await runTurn(agent.runtime, agent.request)
  }
})

test('a compaction on request can be cancelled', async (context) => {
  for (const name of ['claude', 'opencode'] as const) {
    const { runtime, request } = await open(context, name, 'hang')
    const controller = new AbortController()
    const updates = recordCompactions(runtime)
    runtime.onMessage(() => void setTimeout(() => controller.abort(), 100))
    assert.deepEqual(await runtime.compactThread(request, controller.signal), {
      status: 'cancelled'
    })
    assert.equal(updates.at(-1)?.status, 'cancelled')
    assert.equal(runtime.busy, false)
    assert.deepEqual(await runtime.compactThread(request, controller.signal), {
      status: 'cancelled'
    })
  }
})

test('an ACP compaction that fails or has nothing to compact says so', async (context) => {
  const failing = await open(context, 'opencode', 'fail')
  const failed = await failing.runtime.compactThread(failing.request)
  assert.equal(failed.status, 'failed')
  assert.doesNotMatch(JSON.stringify(failed), /secret/)
  // The instructions must go ahead of the first real prompt, not of a command.
  const fresh = await open(context, 'opencode', 'full', 'Be brief')
  assert.deepEqual(await fresh.runtime.compactThread(fresh.request), {
    status: 'failed',
    message: 'The Thread has nothing to compact yet.'
  })
})

test('a Thread that opens during its compaction waits, unaware of the compaction', async (context) => {
  for (const name of ['claude', 'opencode'] as const) {
    const { runtime, request } = await open(context, name)
    await runTurn(runtime, request)
    const order: string[] = []
    // A Conversation without a Turn of its own yet would take over the one of the compaction.
    runtime.onMessage((message) => {
      const { method } = message as { method: string }
      if (method !== 'thread/compaction/updated') order.push(method)
    })
    const compacting = runtime.compactThread(request).then(() => order.push('compacted'))
    await runtime.openThread({ ...request, sandbox: 'read-only', approvalPolicy: 'never' })
    order.push('opened')
    await compacting
    assert.deepEqual(order.toSorted(), ['compacted', 'opened'])
  }
})

test('a compaction that took place before it was cancelled counts', async (context) => {
  const { runtime, request } = await open(context, 'claude', 'late')
  const controller = new AbortController()
  const compacting = runtime.compactThread(request, controller.signal)
  setTimeout(() => controller.abort(), 500)
  assert.deepEqual(await compacting, { status: 'completed' })
})

test('without a model, the context is that of the last Turn', async (context) => {
  const { runtime, request } = await open(context, 'claude')
  await runTurn(runtime, { ...request, model: 'haiku' })
  assert.deepEqual((await runtime.readContext(request)).maximum, measured(200_000))
})
