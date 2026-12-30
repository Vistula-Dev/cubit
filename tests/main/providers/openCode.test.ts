import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { buildAcpPrompt, extractJsonText } from '../../../src/main/providers/acp/acpPrompt.ts'
import type { RuntimeSandbox } from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { openCodeShimBinaries } from '../../../src/main/providers/discovery.ts'
import {
  commandActions,
  mergeTool,
  toolItem
} from '../../../src/main/providers/openCode/openCodeItems.ts'
import { parseOpenCodeModels } from '../../../src/main/providers/openCode/openCodeModels.ts'
import { OpenCodeProcess } from '../../../src/main/providers/openCode/OpenCodeProcess.ts'

// A stand-in for `opencode acp` that replays a scripted ACP session for one prompt.
const fakeAgent = `
if (process.argv[3] === 'session') {
  require('node:fs').writeFileSync(process.env.DELETED_SESSION, process.argv.slice(4).join(' '))
  process.exit(0)
}
const readline = require('node:readline')
const write = (value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\\n')
const mode = process.argv[2]
const file = mode === 'outside' ? '../outside.txt' : 'inside.txt'
const update = (u) => write({ method: 'session/update', params: { sessionId: 's1', update: u } })
let prompt
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.method === 'initialize') write({ id: message.id, result: { agentInfo: { version: '1.19.6' } } })
  if (message.method === 'session/new') write({ id: message.id, result: { sessionId: 's1' } })
  if (message.method === 'session/resume') write({ id: message.id, result: {} })
  if (message.method === 'session/set_model') write({ id: message.id, result: {} })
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
    if (process.env.EXTERNAL_TOOL) {
      const { name, kind, path } = JSON.parse(process.env.EXTERNAL_TOOL)
      update({ sessionUpdate: 'tool_call', toolCallId: 't2', title: name, kind, status: 'pending', rawInput: {} })
      update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', title: name, kind, status: 'in_progress', rawInput: name === 'grep' ? { path, pattern: 'x' } : { filePath: path } })
      write({ id: 0, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 't2', title: 'external_directory', kind: 'other', rawInput: { filepath: path }, locations: [] }, options: [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'reject', kind: 'reject_once' }] } })
      return
    }
    update({ sessionUpdate: 'tool_call', toolCallId: 't2', title: 'write', kind: 'edit', status: 'pending', rawInput: {} })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', title: 'write', kind: 'edit', status: 'in_progress', rawInput: { filePath: file, content: 'x' } })
    write({ id: 0, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 't2', kind: 'edit', rawInput: { filepath: file } }, options: [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'reject', kind: 'reject_once' }] } })
    return
  }
  if (message.id === 0 && message.result) {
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
  sandbox: RuntimeSandbox = 'workspace-write',
  tool?: { name: string; kind: string; path: string },
  readableFiles?: string[]
): Promise<Recorded[]> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-test-'))
  const script = join(directory, 'opencode.cjs')
  await writeFile(script, fakeAgent)
  const runtime = new OpenCodeProcess({
    executable: process.execPath,
    args: [script, mode],
    env: { ...process.env, ...(tool ? { EXTERNAL_TOOL: JSON.stringify(tool) } : {}) }
  })
  try {
    const messages: Recorded[] = []
    const { id: threadId } = await runtime.openThread({
      cwd: directory,
      sandbox,
      approvalPolicy: 'on-request'
    })
    assert.equal(runtime.version, '1.19.6')
    const completed = new Promise<void>((done) => {
      runtime.onMessage((message) => {
        const recorded = message as Recorded
        messages.push(recorded)
        if (recorded.method === 'item/started' && mode === 'hang')
          void runtime.interruptTurn(threadId, recorded.params.turnId as string)
        if (recorded.method.endsWith('/requestApproval')) {
          queueMicrotask(() =>
            mode === 'deny' ? runtime.decline(recorded.id!) : runtime.approve(recorded.id!)
          )
          return true
        }
        if (recorded.method === 'turn/completed') done()
        return false
      })
    })
    await runtime.startTurn({
      threadId,
      cwd: directory,
      input: [{ type: 'text', text: 'Go' }],
      model: 'opencode/big-pickle',
      outputSchema: { type: 'object' },
      readableFiles
    })
    assert.equal(runtime.busy, true)
    await completed
    assert.equal(runtime.busy, false)
    assert.equal(runtime['threads'].get(threadId)?.turn, undefined)
    return messages
  } finally {
    await runtime.stop()
    await rm(directory, { recursive: true, force: true })
  }
}

/** Items without the generated Turn id that starts their own ids. */
const completedItems = (messages: Recorded[]): Array<Record<string, unknown>> =>
  messages
    .filter(({ method }) => method === 'item/completed')
    .map(({ params }) => {
      const item = params.item as Record<string, unknown>
      return { ...item, id: String(item.id).replace(`${params.turnId}:`, '') }
    })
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
  assert.deepEqual(items[0], { id: 'p1', type: 'reasoning', summary: ['Thinking'] })
  assert.deepEqual(items[1], { id: 'm1', type: 'agentMessage', text: 'Hello' })
  assert.deepEqual(items.at(-1), {
    id: 'structured-output',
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
  assert.deepEqual(write?.changes, [{ path: 'inside.txt', kind: { type: 'add' }, diff: '+x' }])
})

test('OpenCode reads exactly the attached files without asking', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-attached-'))
  const attached = join(directory, '0-startup.log')
  const neighbor = join(directory, '1-other.log')
  await writeFile(attached, 'error')
  await writeFile(neighbor, 'secret')
  const attempt = async (
    name: string,
    kind: string,
    path: string
  ): Promise<{ asked: boolean; status: unknown }> => {
    const messages = await runTurn('deny', 'read-only', { name, kind, path }, [attached])
    return {
      asked: messages.some(({ method }) => method.endsWith('/requestApproval')),
      status: completedItems(messages).find(({ id }) => id === 't2')?.status
    }
  }
  try {
    const [read, search, folder, other, write] = await Promise.all([
      attempt('read', 'read', attached),
      attempt('grep', 'search', attached),
      attempt('grep', 'search', directory),
      attempt('read', 'read', neighbor),
      attempt('write', 'edit', attached)
    ])
    assert.deepEqual(read, { asked: false, status: 'completed' })
    assert.deepEqual(search, { asked: false, status: 'completed' })
    assert.deepEqual(folder, { asked: true, status: 'declined' })
    assert.deepEqual(other, { asked: true, status: 'declined' })
    assert.equal(write.status, 'declined')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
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
  assert.deepEqual((messages.at(-1)?.params.turn as { error: unknown }).error, {
    message: 'OpenCode process exited. Refresh to reconnect.'
  })
})

test('structured ACP replies are reduced to their JSON value', () => {
  assert.equal(extractJsonText('{"a":1}'), '{"a":1}')
  assert.equal(extractJsonText('Here:\n```json\n{"a":[1]}\n```\nDone.'), '{"a":[1]}')
  assert.equal(extractJsonText('Sure! {"a":{"b":2}} hope that helps'), '{"a":{"b":2}}')
})

test('ACP prompts carry instructions, skills, images, and the output contract', () => {
  const prompt = buildAcpPrompt(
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
    { type: 'text', text: 'Use these skills for this request: tdd' },
    { type: 'text', text: 'Hi' },
    { type: 'image', mimeType: 'image/png', data: 'AAAA' }
  ])
  assert.match(JSON.stringify(prompt[4]), /JSON Schema/)
})

test('OpenCode model ids are read from the models command', () => {
  const details = (context: unknown): string =>
    JSON.stringify({ api: { url: 'https://example.com/v1' }, limit: { context } }, null, 2)
  const models = parseOpenCodeModels(
    [
      'opencode/big-pickle',
      details(200_000).replaceAll('\n', '\r\n'),
      'lmstudio/qwen/qwen3',
      // OpenCode prints zero for a model whose limit it does not know.
      details(0),
      '',
      'Warning: cache',
      'opencode/big-pickle',
      'local/without-details',
      'local/broken',
      '{',
      '  "limit": oops',
      '}'
    ].join('\n')
  )
  assert.deepEqual(
    models.map(({ id, capabilities }) => [id, capabilities?.maxContextTokens]),
    [
      ['opencode/big-pickle', 200_000],
      ['lmstudio/qwen/qwen3', null],
      ['local/without-details', null],
      ['local/broken', null]
    ]
  )
  // Whether a model takes images is not judged from this list.
  assert.equal(models[0].capabilities?.images, null)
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

test('an OpenCode change names every path it knows and none it does not', () => {
  const edit = mergeTool(undefined, {
    sessionUpdate: 'tool_call',
    toolCallId: 't',
    title: 'edit',
    kind: 'edit',
    rawInput: { filePath: 'a.ts' },
    locations: [{ path: 'b.ts' }]
  })
  const paths = (item: ReturnType<typeof toolItem>): string[] =>
    item.type === 'fileChange' ? item.changes.map(({ path }) => path) : []
  assert.deepEqual(paths(toolItem(edit, '.', 'inProgress')), ['a.ts', 'b.ts'])
  const unknown = { ...edit, input: {}, locations: [] }
  assert.deepEqual(paths(toolItem(unknown, '.', 'inProgress')), [])
})

test('OpenCode forgets a single Turn after it ends and a temporary Thread once it is closed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-test-'))
  const script = join(directory, 'opencode.cjs')
  const deleted = join(directory, 'deleted.txt')
  await writeFile(script, fakeAgent)
  const runtime = new OpenCodeProcess({
    executable: process.execPath,
    args: [script, 'hang'],
    env: { ...process.env, DELETED_SESSION: deleted }
  })
  const request = { cwd: directory, sandbox: 'read-only', approvalPolicy: 'never' } as const
  const runTurn = async (threadId: string): Promise<void> => {
    const completed = new Promise<void>((done) => {
      const unsubscribe = runtime.onMessage((message) => {
        const { method, params } = message as Recorded
        if (method === 'item/started') void runtime.interruptTurn(threadId, params.turnId as string)
        if (method !== 'turn/completed') return
        unsubscribe()
        done()
      })
    })
    await runtime.startTurn({
      threadId,
      cwd: directory,
      input: [{ type: 'text', text: 'Go' }]
    })
    await completed
  }
  const deletedSession = async (): Promise<string> => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const content = await readFile(deleted, 'utf8').catch(() => '')
      if (content) return content
      await delay(50)
    }
    throw new Error('OpenCode was not asked to delete the session.')
  }
  try {
    const single = await runtime.openThread({ ...request, singleTurn: true })
    await runTurn(single.id)
    assert.equal(await deletedSession(), 'delete s1')
    await rm(deleted)

    const temporary = await runtime.openThread({
      ...request,
      temporary: { source: 'test', config: {} }
    })
    await runTurn(temporary.id)
    // The Thread is still open, so a second Turn can continue it.
    await runTurn(temporary.id)
    await assert.rejects(readFile(deleted))
    await runtime.closeThread(temporary.id)
    assert.equal(await deletedSession(), 'delete s1')
  } finally {
    await runtime.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('OpenCode forgets the longest unused Threads, which it can resume', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-opencode-threads-'))
  const script = join(directory, 'opencode.cjs')
  await writeFile(script, fakeAgent)
  const runtime = new OpenCodeProcess({
    executable: process.execPath,
    args: [script, 'allow'],
    env: process.env
  })
  const request = { cwd: directory, sandbox: 'read-only', approvalPolicy: 'never' } as const
  try {
    // Its instructions are only sent with the first prompt, so this Thread is not forgotten.
    await runtime.openThread({ ...request, developerInstructions: 'Answer briefly' })
    for (let index = 0; index < 50; index++)
      await runtime.openThread({ ...request, threadId: `thread-${index}` })
    await runtime.openThread({ ...request, threadId: 'thread-0' })
    await runtime.openThread({ ...request, threadId: 'latest' })
    const threads = [...runtime['threads'].keys()]
    assert.ok(threads.length <= 51)
    assert.deepEqual(
      ['s1', 'thread-0', 'thread-1', 'latest'].map((id) => threads.includes(id)),
      [true, true, false, true]
    )
  } finally {
    await runtime.stop()
    await rm(directory, { recursive: true, force: true })
  }
})
