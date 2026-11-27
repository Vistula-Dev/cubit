import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { ClaudeSandbox } from '../src/main/providers/claudeCode/ClaudeCodeTurn.ts'
import { openCodeShimBinaries } from '../src/main/providers/discovery.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { openCodeModelIds, turnPrompt } from '../src/main/providers/openCode/OpenCodeProcess.ts'
import { OpenCodeTurn, structuredText } from '../src/main/providers/openCode/OpenCodeTurn.ts'
import { acpPermissionRequestSchema } from '../src/main/providers/openCode/openCodeProtocol.ts'
import { commandActions, mergeTool } from '../src/main/providers/openCode/openCodeItems.ts'

// A stand-in for `opencode acp` that replays a scripted ACP session for one prompt.
const fakeAgent = `
const readline = require('node:readline')
const write = (value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n')
const mode = process.argv[2]
const file = mode === 'outside' ? '../outside.txt' : 'inside.txt'
const update = (u) => write({ method: 'session/update', params: { sessionId: 's1', update: u } })
let prompt
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.method === 'session/prompt') {
    prompt = message.id
    update({ sessionUpdate: 'agent_thought_chunk', messageId: 'p1', content: { type: 'text', text: 'Thinking' } })
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'Hel' } })
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'lo' } })
    update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'read', kind: 'read', status: 'pending', rawInput: {} })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'read', kind: 'read', status: 'in_progress', rawInput: { filePath: 'a.txt' } })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'a.txt', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'hi' } }] })
    if (mode === 'hang') return
    if (mode === 'exit') process.exit(1)
    update({ sessionUpdate: 'tool_call', toolCallId: 't2', title: 'write', kind: 'edit', status: 'pending', rawInput: {} })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', title: 'write', kind: 'edit', status: 'in_progress', rawInput: { filePath: file, content: 'x' } })
    write({ id: 0, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 't2', kind: 'edit', rawInput: { filepath: file } }, options: [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'reject', kind: 'reject_once' }] } })
    return
  }
  if (message.id === 0) {
    const allowed = message.result.outcome.optionId === 'once'
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: allowed ? 'written' : 'rejected' } }] })
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'm2', content: { type: 'text', text: 'Result:\\n\`\`\`json\\n{"ok":' + allowed + '}\\n\`\`\`' } })
    write({ id: prompt, result: { stopReason: 'end_turn' } })
  }
  if (message.method === 'session/cancel') write({ id: prompt, result: { stopReason: 'cancelled' } })
})
`

interface Recorded {
  method: string
  id?: string
  params: Record<string, unknown>
}

async function runTurn(
  mode: 'allow' | 'deny' | 'outside' | 'hang' | 'exit',
  sandbox: ClaudeSandbox = 'workspace-write'
): Promise<Recorded[]> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-test-'))
  const script = join(directory, 'opencode.cjs')
  await writeFile(script, fakeAgent)
  let turn!: OpenCodeTurn
  const child = new OwnedProcess(
    process.execPath,
    [script, mode === 'deny' ? 'allow' : mode],
    process.env,
    directory,
    true,
    () => {}
  )
  child.onMessage((message) => {
    const permission = acpPermissionRequestSchema.safeParse(message)
    if (!permission.success) return false
    turn.permission(permission.data)
    return true
  })
  child.onMessage((message) => {
    const update = (message as { method?: string; params?: { update?: unknown } }).params?.update
    if ((message as { method?: string }).method !== 'session/update') return false
    turn.update(update)
    return true
  })
  try {
    const messages: Recorded[] = []
    await new Promise<void>((done) => {
      turn = new OpenCodeTurn({
        process: child,
        sessionId: 's1',
        turnId: 'turn',
        cwd: directory,
        sandbox,
        prompt: [{ type: 'text', text: 'Go' }],
        structuredOutput: true,
        emit: (message) => {
          const recorded = message as Recorded
          messages.push(recorded)
          if (recorded.method === 'item/started' && mode === 'hang') turn.interrupt()
          if (recorded.method.endsWith('/requestApproval')) {
            queueMicrotask(() => turn.respond(recorded.id!, mode !== 'deny'))
            return true
          }
          if (recorded.method === 'turn/completed') done()
          return false
        }
      })
    })
    return messages
  } finally {
    await child.stop()
    await rm(directory, { recursive: true, force: true })
  }
}

const completedItems = (messages: Recorded[]): Array<Record<string, unknown>> =>
  messages
    .filter(({ method }) => method === 'item/completed')
    .map(({ params }) => params.item as Record<string, unknown>)
const turnStatus = (messages: Recorded[]): unknown =>
  (messages.at(-1)?.params.turn as { status: string }).status

test('an OpenCode Turn streams text and reasoning, then completes with structured output', async () => {
  const messages = await runTurn('allow')
  const deltas = messages.filter(({ method }) => method === 'item/agentMessage/delta')
  assert.deepEqual(
    deltas.map(({ params }) => params.delta),
    ['Hel', 'lo', 'Result:\n```json\n{"ok":true}\n```']
  )
  const items = completedItems(messages)
  assert.deepEqual(items[0], { id: 'turn:p1', type: 'reasoning', summary: ['Thinking'] })
  assert.deepEqual(items[1], { id: 'turn:m1', type: 'agentMessage', text: 'Hello' })
  assert.deepEqual(items.at(-1), {
    id: 'turn:structured-output',
    type: 'agentMessage',
    text: '{"ok":true}'
  })
  assert.equal(turnStatus(messages), 'completed')
})

test('OpenCode tool calls become Codex command and file-change items', async () => {
  const messages = await runTurn('allow')
  const read = messages.find(
    ({ method, params }) => method === 'item/started' && (params.item as { id: string }).id === 't1'
  )
  assert.ok(read)
  const items = completedItems(messages)
  const readDone = items.find(({ id }) => id === 't1')
  assert.equal(readDone?.type, 'commandExecution')
  assert.equal(readDone?.status, 'completed')
  assert.equal(readDone?.aggregatedOutput, 'hi')
  assert.deepEqual(readDone?.commandActions, [
    { type: 'read', command: 'read a.txt', name: 'a.txt', path: 'a.txt' }
  ])
  const write = items.find(({ id }) => id === 't2')
  assert.equal(write?.type, 'fileChange')
  assert.equal(write?.status, 'completed')
  assert.deepEqual(write?.changes, [{ path: 'inside.txt', kind: 'add', diff: '+x' }])
})

test('OpenCode edit approvals are forwarded and declines are reported', async () => {
  const allowed = await runTurn('allow')
  assert.ok(allowed.some(({ method }) => method === 'item/fileChange/requestApproval'))
  const declined = await runTurn('deny')
  assert.ok(declined.some(({ method }) => method === 'item/fileChange/requestApproval'))
  assert.equal(completedItems(declined).find(({ id }) => id === 't2')?.status, 'declined')
  assert.equal(turnStatus(declined), 'completed')
})

test('read-only and out-of-workspace OpenCode edits are declined without asking', async () => {
  for (const [mode, sandbox] of [
    ['allow', 'read-only'],
    ['outside', 'workspace-write']
  ] as const) {
    const messages = await runTurn(mode, sandbox)
    assert.ok(!messages.some(({ method }) => method.endsWith('/requestApproval')))
    assert.equal(completedItems(messages).find(({ id }) => id === 't2')?.status, 'declined')
  }
})

test('interrupting an OpenCode Turn cancels the session', async () => {
  assert.equal(turnStatus(await runTurn('hang')), 'interrupted')
})

test('an OpenCode Turn fails when its process exits', async () => {
  const messages = await runTurn('exit')
  assert.equal(turnStatus(messages), 'failed')
  assert.ok(messages.some(({ method }) => method === 'error'))
})

test('structured OpenCode replies are reduced to their JSON value', () => {
  assert.equal(structuredText('{"a":1}'), '{"a":1}')
  assert.equal(structuredText('Here:\n```json\n{"a":[1]}\n```\nDone.'), '{"a":[1]}')
  assert.equal(structuredText('Sure! {"a":{"b":2}} hope that helps'), '{"a":{"b":2}}')
})

test('OpenCode prompts carry instructions, skills, images, and the output contract', () => {
  const prompt = turnPrompt(
    [
      { type: 'skill', name: 'tdd' },
      { type: 'text', text: 'Hi' },
      { type: 'image', url: 'data:image/png;base64,AAAA' }
    ],
    'Be brief.',
    { type: 'object' }
  )
  assert.deepEqual(prompt.slice(0, 4), [
    { type: 'text', text: 'Be brief.' },
    {
      type: 'text',
      text: 'Use these skills for this request, loading each with the skill tool: tdd'
    },
    { type: 'text', text: 'Hi' },
    { type: 'image', mimeType: 'image/png', data: 'AAAA' }
  ])
  assert.match(JSON.stringify(prompt[4]), /JSON Schema/)
})

test('OpenCode model ids are read from the models command', () => {
  assert.deepEqual(
    openCodeModelIds(
      'opencode/big-pickle\r\nlmstudio/qwen/qwen3\n\nWarning: cache\nopencode/big-pickle\n'
    ),
    ['opencode/big-pickle', 'lmstudio/qwen/qwen3']
  )
})

test('OpenCode Windows shims resolve to the executable they launch', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-shim-'))
  try {
    const pnpm = join(directory, 'opencode.cmd')
    await writeFile(
      pnpm,
      '@SETLOCAL\r\n@"%~dp0\\..\\global\\v11\\abc\\node_modules\\opencode-ai\\bin\\opencode.exe"  %*\r\n'
    )
    assert.deepEqual(await openCodeShimBinaries(pnpm), [
      resolve(
        directory,
        '..',
        'global',
        'v11',
        'abc',
        'node_modules',
        'opencode-ai',
        'bin',
        'opencode.exe'
      ),
      join(directory, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')
    ])
    assert.deepEqual(await openCodeShimBinaries(join(directory, 'missing.cmd')), [
      join(directory, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')
    ])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('an OpenCode read of a directory counts as listing files', () => {
  const started = mergeTool(undefined, {
    sessionUpdate: 'tool_call',
    toolCallId: 't',
    title: 'read',
    rawInput: { filePath: 'src' }
  })
  const listed = mergeTool(started, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 't',
    status: 'completed',
    rawOutput: { output: 'a.ts', metadata: { display: { type: 'directory' } } }
  })
  assert.deepEqual(commandActions(listed), [
    { type: 'listFiles', command: 'read src', path: 'src' }
  ])
})
