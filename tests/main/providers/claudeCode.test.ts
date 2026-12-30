import assert from 'node:assert/strict'
import type { RuntimeSandbox } from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { ClaudeCodeProcess } from '../../../src/main/providers/claudeCode/ClaudeCodeProcess.ts'
import { ClaudeCodeTurn } from '../../../src/main/providers/claudeCode/ClaudeCodeTurn.ts'
import { commandActions, toolItem } from '../../../src/main/providers/claudeCode/claudeCodeItems.ts'
import { listClaudeSkills } from '../../../src/main/providers/claudeCode/claudeCodeSkills.ts'
import {
  claudeCodeRateLimitUpdate,
  claudeCodeUsageReply
} from '../../../src/main/providers/claudeCode/claudeCodeUsage.ts'
import { mergeAllowance } from '../../../src/main/providers/allowance.ts'
import { difficultyEstimateSchema } from '../../../src/shared/workItems/difficultyEstimate.ts'

// A stand-in for `claude --print` that replays a scripted stream-json session.
const fakeCli = `
const readline = require('node:readline')
const write = (value) => process.stdout.write(JSON.stringify(value) + '\\n')
const mode = process.argv[2]
const lines = readline.createInterface({ input: process.stdin })
let step = 0
lines.on('line', (line) => {
  const message = JSON.parse(line)
  if (step++ === 0) {
    write({ type: 'system', subtype: 'init', session_id: 'session' })
    write({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', resetsAt: 1794425400, unifiedWindows: { five_hour: { utilization: 0.42, resetsAt: 1794425400 }, seven_day: { utilization: 0.05, resetsAt: 1794787200 } } } })
    write({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm1' } } })
    write({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
    write({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } } })
    write({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } } })
    write({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'text', text: 'Hello' }] } })
    write({ type: 'assistant', parent_tool_use_id: 'task', message: { id: 'sub', content: [{ type: 'text', text: 'subagent' }] } })
    if (mode === 'hang') return
    const file = mode === 'outside' ? '../outside.txt' : 'inside.txt'
    const { name, input } = process.argv[3] ? JSON.parse(process.argv[3]) : { name: 'Write', input: { file_path: file, content: 'x' } }
    write({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name, input }] } })
    write({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: name, input, tool_use_id: 't1' } })
    return
  }
  if (message.type === 'control_response') {
    const allowed = message.response.response.behavior === 'allow'
    write({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: allowed ? 'written' : 'denied', is_error: !allowed }] } })
    write({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm2', content: [{ type: 'text', text: allowed ? 'Done' : 'Declined' }] } })
    write({ type: 'result', subtype: 'success', is_error: false, result: 'Done', structured_output: { ok: allowed } })
  }
  if (message.type === 'control_request' && message.request.subtype === 'interrupt')
    write({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['aborted'] })
})
lines.on('close', () => process.exit(0))
`

interface Recorded {
  method: string
  id?: string
  params: Record<string, unknown>
}

async function runTurn(
  mode: 'allow' | 'deny' | 'outside' | 'hang',
  sandbox: RuntimeSandbox = 'workspace-write',
  tool?: { name: string; input: Record<string, string> },
  readableFiles?: string[]
): Promise<Recorded[]> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-claude-test-'))
  try {
    const script = join(directory, 'claude.cjs')
    await writeFile(script, fakeCli)
    const messages: Recorded[] = []
    let turn!: ClaudeCodeTurn
    await new Promise<void>((resolve) => {
      turn = new ClaudeCodeTurn({
        executable: process.execPath,
        args: [script, mode === 'deny' ? 'allow' : mode, ...(tool ? [JSON.stringify(tool)] : [])],
        env: process.env,
        cwd: directory,
        threadId: 'thread',
        turnId: 'turn',
        sandbox,
        readableFiles,
        content: [{ type: 'text', text: 'Go' }],
        structuredOutput: true,
        emit: (message) => {
          const recorded = message as Recorded
          messages.push(recorded)
          if (recorded.id) setImmediate(() => turn.respond(recorded.id!, mode !== 'deny'))
          if (recorded.method === 'item/agentMessage/delta' && mode === 'hang') turn.interrupt()
          if (recorded.method === 'turn/completed') resolve()
          return true
        },
        onSessionStarted: () => {},
        onCompaction: () => {},
        onExit: () => {}
      })
    })
    await turn.stop()
    return messages
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const completed = (messages: Recorded[]): Record<string, unknown>[] =>
  messages
    .filter(({ method }) => method === 'item/completed')
    .map(({ params }) => params.item as Record<string, unknown>)

test('Claude Code Turns stream text, request approval, and complete', async () => {
  const messages = await runTurn('allow')
  assert.deepEqual(
    messages
      .filter(({ method }) => method === 'item/agentMessage/delta')
      .map(({ params }) => [params.itemId, params.delta]),
    [
      ['m1:0', 'Hel'],
      ['m1:0', 'lo']
    ]
  )
  const items = completed(messages)
  assert.deepEqual(items[0], { id: 'm1:0', type: 'agentMessage', text: 'Hello' })
  assert.ok(!items.some((item) => item.text === 'subagent'))
  const approval = messages.find(({ method }) => method === 'item/fileChange/requestApproval')
  assert.equal(approval?.params.itemId, 't1')
  assert.equal(items.find(({ id }) => id === 't1')?.status, 'completed')
  assert.equal(items.at(-1)?.text, JSON.stringify({ ok: true }))
  assert.deepEqual(messages.at(-1)?.params.turn, { id: 'turn', status: 'completed', error: null })
  assert.deepEqual(messages.find(({ method }) => method === 'account/rateLimits/updated')?.params, {
    rateLimits: {
      limitId: 'claude',
      primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1794425400 },
      secondary: { usedPercent: 5, windowDurationMins: 10080, resetsAt: 1794787200 }
    }
  })
})

test('Declined Claude Code permissions mark the tool declined', async () => {
  const items = completed(await runTurn('deny'))
  assert.equal(items.find(({ id }) => id === 't1')?.status, 'declined')
  assert.equal(items.at(-1)?.text, JSON.stringify({ ok: false }))
})

test('Workspace-write Turns deny edits outside the working directory without asking', async () => {
  const messages = await runTurn('outside')
  assert.ok(!messages.some(({ method }) => method.endsWith('/requestApproval')))
  assert.equal(completed(messages).find(({ id }) => id === 't1')?.status, 'declined')
})

test('Claude Code reads exactly the attached files without asking', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-claude-attached-'))
  const attached = join(directory, '0-startup.log')
  const neighbor = join(directory, '1-other.log')
  await writeFile(attached, 'error')
  await writeFile(neighbor, 'secret')
  const attempt = async (
    name: string,
    input: Record<string, string>
  ): Promise<{ asked: boolean; status: unknown }> => {
    const messages = await runTurn('deny', 'read-only', { name, input }, [attached])
    return {
      asked: messages.some(({ method }) => method.endsWith('/requestApproval')),
      status: completed(messages).find(({ id }) => id === 't1')?.status
    }
  }
  try {
    const [read, search, folder, other, write] = await Promise.all([
      attempt('Read', { file_path: attached }),
      attempt('Grep', { pattern: 'error', path: attached }),
      attempt('Grep', { pattern: 'error', path: directory }),
      attempt('Read', { file_path: neighbor }),
      attempt('Write', { file_path: attached, content: 'x' })
    ])
    assert.deepEqual(read, { asked: false, status: 'completed' })
    assert.deepEqual(search, { asked: false, status: 'completed' })
    assert.deepEqual(folder, { asked: true, status: 'declined' })
    assert.deepEqual(other, { asked: true, status: 'declined' })
    assert.deepEqual(write, { asked: false, status: 'declined' })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('Interrupted Claude Code Turns finish as interrupted', async () => {
  const messages = await runTurn('hang')
  assert.deepEqual(messages.at(-1)?.params.turn, {
    id: 'turn',
    status: 'interrupted',
    error: null
  })
  assert.ok(!messages.some(({ method }) => method === 'error'))
})

test('Claude Code tools map onto Codex Thread items', () => {
  assert.deepEqual(commandActions({ name: 'Read', input: { file_path: 'src/a.ts' } }), [
    { type: 'read', command: 'Read src/a.ts', name: 'a.ts', path: 'src/a.ts' }
  ])
  assert.deepEqual(commandActions({ name: 'Glob', input: { pattern: '**/*.ts' } }), [
    { type: 'listFiles', command: 'Glob **/*.ts', path: null }
  ])
  const command = toolItem(
    { type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'ls' } },
    '/w',
    'inProgress'
  )
  assert.equal(command?.type === 'commandExecution' && command.command, 'ls')
  assert.deepEqual(
    toolItem(
      { type: 'tool_use', id: 'm', name: 'mcp__docs__search', input: { q: 'x' } },
      '/w',
      'completed',
      { type: 'tool_result', tool_use_id: 'm', content: [{ type: 'text', text: 'found' }] }
    ),
    {
      id: 'm',
      type: 'mcpToolCall',
      server: 'docs',
      tool: 'search',
      status: 'completed',
      arguments: { q: 'x' },
      result: 'found'
    }
  )
  assert.equal(
    toolItem({ type: 'tool_use', id: 's', name: 'StructuredOutput', input: {} }, '/w', 'completed'),
    null
  )
})

test('Claude Code skills come from personal and project skill directories', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-claude-skills-'))
  try {
    const write = async (root: string, name: string, description: string): Promise<void> => {
      await mkdir(join(root, name), { recursive: true })
      await writeFile(
        join(root, name, 'SKILL.md'),
        `---\nname: ${name}\ndescription: "${description}"\n---\nBody`
      )
    }
    await write(join(directory, 'config', 'skills'), 'shared', 'Personal')
    await write(join(directory, 'repo', '.claude', 'skills'), 'shared', 'Project')
    await write(join(directory, 'repo', '.claude', 'skills'), 'local', 'Only project')
    const result = await listClaudeSkills(join(directory, 'repo'), join(directory, 'config'))
    assert.deepEqual(
      result.map(({ name, description, scope }) => [name, description, scope]).sort(),
      [
        ['local', 'Only project', 'repo'],
        ['shared', 'Personal', 'user']
      ]
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('Claude Code usage replies map onto 5-hour and weekly allowance windows', () => {
  const reply = (response: object): object => ({
    type: 'control_response',
    response: { subtype: 'success', request_id: 'cubit-usage', response }
  })
  assert.deepEqual(
    claudeCodeUsageReply(
      reply({
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 56, resets_at: '2026-11-11T19:30:00.046822+00:00' },
          seven_day: { utilization: 4, resets_at: null },
          seven_day_opus: null
        }
      })
    ),
    {
      rateLimits: {
        primary: { usedPercent: 56, windowDurationMins: 300, resetsAt: 1794425400 },
        secondary: { usedPercent: 4, windowDurationMins: 10080, resetsAt: null }
      }
    }
  )
  assert.equal(claudeCodeUsageReply(reply({ rate_limits_available: false })), null)
  assert.ok(
    claudeCodeUsageReply({
      type: 'control_response',
      response: { subtype: 'error', request_id: 'cubit-usage', error: 'nope' }
    }) instanceof Error
  )
  assert.equal(claudeCodeUsageReply({ type: 'system', subtype: 'init' }), undefined)
})

test('Claude Code usage replies group per-model weekly limits and extra usage', () => {
  const allowance = claudeCodeUsageReply({
    type: 'control_response',
    response: {
      subtype: 'success',
      request_id: 'cubit-usage',
      response: {
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 10, resets_at: null },
          seven_day: { utilization: 20, resets_at: null },
          model_scoped: [{ display_name: 'Fable', utilization: 30, resets_at: null }],
          spend: { enabled: true, percent: 40 },
          extra_usage: 'unexpected'
        }
      }
    }
  })
  const week = { windowDurationMins: 10080, resetsAt: null }
  const main = {
    primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: null },
    secondary: { usedPercent: 20, ...week }
  }
  assert.deepEqual(allowance, {
    rateLimits: main,
    rateLimitsByLimitId: {
      claude: main,
      Fable: { secondary: { usedPercent: 30, ...week } },
      'Extra usage': { primary: { usedPercent: 40, windowDurationMins: 43200, resetsAt: null } }
    }
  })
})

test('Live rate-limit updates replace only the windows they carry', () => {
  assert.equal(claudeCodeRateLimitUpdate({ rateLimitType: 'overage', utilization: 0.5 }), undefined)
  const weekly = claudeCodeRateLimitUpdate({ rateLimitType: 'seven_day', utilization: 0.255 })
  assert.deepEqual(weekly, {
    limitId: 'claude',
    secondary: { usedPercent: 26, windowDurationMins: 10080, resetsAt: null }
  })
  const primary = { usedPercent: 50, windowDurationMins: 300, resetsAt: 1 }
  const fable = { secondary: { usedPercent: 5 } }
  // Without groups only the main limits change.
  assert.deepEqual(mergeAllowance({ rateLimits: { primary } }, weekly!, 'claude'), {
    rateLimits: { primary, secondary: weekly!.secondary }
  })
  // With groups, the main group changes too and other groups are kept.
  const grouped = mergeAllowance(
    { rateLimits: { primary }, rateLimitsByLimitId: { claude: { primary }, Fable: fable } },
    weekly!,
    'claude'
  )
  assert.deepEqual(grouped.rateLimitsByLimitId, {
    claude: { primary, secondary: weekly!.secondary },
    Fable: fable
  })
  // A new non-main group keeps the main limit beside it.
  assert.deepEqual(
    mergeAllowance({ rateLimits: { primary } }, { limitId: 'other', primary }, 'codex')
      .rateLimitsByLimitId,
    { codex: { primary }, other: { primary, secondary: undefined } }
  )
})

test('Claude Code Threads restrict read-only Turns, resume their session and refuse overlap', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-claude-process-'))
  const script = join(directory, 'claude.cjs')
  const log = join(directory, 'arguments.jsonl')
  // Finishes every Turn once the test has seen that a second one is refused.
  await writeFile(
    script,
    `require('node:fs').appendFileSync(process.env.ARGUMENTS_LOG, JSON.stringify(process.argv.slice(2)) + '\\n')
const write = (value) => process.stdout.write(JSON.stringify(value) + '\\n')
const lines = require('node:readline').createInterface({ input: process.stdin })
lines.on('line', () => {
  write({ type: 'system', subtype: 'init', session_id: 'session' })
  setTimeout(() => write({ type: 'result', subtype: 'success', is_error: false, result: 'Done' }), 50)
})
lines.on('close', () => process.exit(0))`
  )
  let removeCredits = true
  const outputSchema = z.toJSONSchema(difficultyEstimateSchema)
  const runtime = new ClaudeCodeProcess({
    executable: process.execPath,
    args: [script],
    env: { ...process.env, ARGUMENTS_LOG: log },
    configDirectory: directory,
    removeAgentCredits: () => removeCredits
  })
  try {
    const thread = await runtime.openThread({
      cwd: directory,
      model: 'sonnet',
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write'
    })
    const runToEnd = async (sandbox: RuntimeSandbox, threadId = thread.id): Promise<void> => {
      const params = {
        threadId,
        cwd: directory,
        input: [{ type: 'text' as const, text: 'Go' }],
        sandbox,
        outputSchema
      }
      const finished = new Promise<void>((resolve) => {
        const unsubscribe = runtime.onMessage((message) => {
          if ((message as Recorded).method !== 'turn/completed') return
          unsubscribe()
          resolve()
        })
      })
      await runtime.startTurn(params)
      await assert.rejects(runtime.startTurn(params), /already has an active Turn/)
      await finished
    }
    await runToEnd('read-only')
    removeCredits = false
    await runToEnd('workspace-write')
    const single = await runtime.openThread({
      cwd: directory,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      singleTurn: true
    })
    await runToEnd('read-only', single.id)
    const [first, second, third] = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[])
    const option = (args: string[], name: string): string | undefined =>
      args.includes(name) ? args[args.indexOf(name) + 1] : undefined
    assert.equal(option(first, '--tools'), 'Read,Glob,Grep,Skill,Task')
    assert.equal(option(first, '--permission-mode'), 'default')
    assert.equal(option(first, '--session-id'), thread.id)
    assert.equal(option(first, '--model'), 'sonnet')
    assert.deepEqual(JSON.parse(option(first, '--settings')!).attribution, { commit: '', pr: '' })
    // Claude Code exits at startup when the schema names a draft it cannot resolve.
    const passedSchema = JSON.parse(option(first, '--json-schema')!)
    assert.ok(!('$schema' in passedSchema))
    assert.deepEqual(passedSchema.properties, outputSchema.properties)
    assert.equal(option(second, '--settings'), undefined)
    assert.equal(option(second, '--tools'), undefined)
    assert.equal(option(second, '--permission-mode'), 'default')
    assert.equal(option(second, '--resume'), thread.id)
    assert.ok(!first.includes('--no-session-persistence'))
    assert.ok(third.includes('--no-session-persistence'))
    assert.ok(option(second, '--disallowedTools')?.includes('AskUserQuestion'))
  } finally {
    await runtime.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a finished Claude Code Turn is released, but its process still stops with the runtime', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-claude-release-'))
  const script = join(directory, 'claude.cjs')
  // Reports its result and then keeps running, as a CLI does that waits for background work.
  await writeFile(
    script,
    `process.stdin.once('data', () => {
  require('node:fs').writeFileSync('pid', String(process.pid))
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done' }) + '\\n')
})
setInterval(() => {}, 1000)`
  )
  const runtime = new ClaudeCodeProcess({
    executable: process.execPath,
    args: [script],
    env: process.env,
    configDirectory: directory,
    removeAgentCredits: () => false
  })
  const alive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }
  try {
    const { id: threadId } = await runtime.openThread({
      cwd: directory,
      approvalPolicy: 'never',
      sandbox: 'read-only'
    })
    const finished = new Promise<void>((resolve) => {
      runtime.onMessage((message) => {
        if ((message as Recorded).method === 'turn/completed') resolve()
      })
    })
    await runtime.startTurn({ threadId, cwd: directory, input: [{ type: 'text', text: 'Go' }] })
    assert.equal(runtime.busy, true)
    await finished
    assert.equal(runtime.busy, false)
    assert.equal(runtime['threads'].get(threadId)?.turn, undefined)
    const pid = Number(await readFile(join(directory, 'pid'), 'utf8'))
    assert.equal(alive(pid), true)
    await runtime.stop()
    assert.equal(alive(pid), false)
  } finally {
    await runtime.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('Claude Code forgets the longest unused Threads that it can resume', async () => {
  const runtime = new ClaudeCodeProcess({
    executable: process.execPath,
    env: process.env,
    configDirectory: tmpdir(),
    removeAgentCredits: () => false
  })
  const request = { cwd: tmpdir(), approvalPolicy: 'never', sandbox: 'read-only' } as const
  // A new Thread has no session to resume before its first Turn, so it is not forgotten.
  const { id: unstarted } = await runtime.openThread(request)
  const ids = Array.from({ length: 50 }, () => randomUUID())
  for (const threadId of ids) await runtime.openThread({ ...request, threadId })
  await runtime.openThread({ ...request, threadId: ids[0] })
  const latest = randomUUID()
  await runtime.openThread({ ...request, threadId: latest })
  const threads = [...runtime['threads'].keys()]
  assert.ok(threads.length <= 51)
  assert.deepEqual(
    [unstarted, ids[0], ids[1], latest].map((id) => threads.includes(id)),
    [true, true, false, true]
  )
  await runtime.stop()
})

test('a Claude Code executable that cannot launch only fails its own Turn', async () => {
  const runtime = new ClaudeCodeProcess({
    executable: join(tmpdir(), 'missing-cubit-claude'),
    env: process.env,
    configDirectory: tmpdir(),
    removeAgentCredits: () => false
  })
  const { id: threadId } = await runtime.openThread({
    cwd: tmpdir(),
    approvalPolicy: 'never',
    sandbox: 'read-only'
  })
  await assert.rejects(
    runtime.startTurn({ threadId, cwd: tmpdir(), input: [{ type: 'text', text: 'Go' }] }),
    /stopped/
  )
  // An error thrown by the exit of the process would now fail this test as an uncaught one.
  await delay(100)
  assert.equal(runtime.busy, false)
  await runtime.stop()
})
