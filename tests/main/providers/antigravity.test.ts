import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AntigravityProcess } from '../../../src/main/providers/antigravity/AntigravityProcess.ts'
import { acpPermissionOutcome } from '../../../src/main/providers/acp/acpPermissionOutcome.ts'
import {
  extractCommandActions,
  type TrackedAcpToolCall
} from '../../../src/main/providers/antigravity/antigravityItems.ts'
import {
  extractAntigravityModels,
  isAntigravitySupportedVersion,
  parseAntigravityVersion
} from '../../../src/main/providers/antigravity/antigravityProtocol.ts'
import { listAntigravitySkills } from '../../../src/main/providers/antigravity/antigravitySkills.ts'
import { parseAntigravityUsageOutput } from '../../../src/main/providers/antigravity/antigravityUsage.ts'
import { installMethod } from '../../../src/main/providers/ProviderUpdates.ts'

// A stand-in for `agy acp` that speaks ACP JSON-RPC 2.0 over stdio.
const fakeAgyScript = `
const readline = require('node:readline')
const mode = process.env.FAKE_AGY_MODE || 'ok'
const write = (value) => process.stdout.write(JSON.stringify(value) + '\\n')
const lines = readline.createInterface({ input: process.stdin })
let currentModel = 'gemini-3.1-pro'
let currentEffort = 'medium'
let pendingPromptId = null
let pendingSessionId = null
let authenticated = false

function configOptions() {
  return [
    {
      id: 'model',
      category: 'model',
      type: 'select',
      currentValue: currentModel,
      options: [
        { value: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
        { value: 'gemini-3-flash', name: 'Gemini 3 Flash' }
      ]
    },
    {
      id: 'thought_level',
      category: 'thought_level',
      type: 'select',
      currentValue: currentEffort,
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' }
      ]
    }
  ]
}

lines.on('line', (line) => {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') {
    const version = mode === 'old' ? 'agy_acp_server_1.4.0' : 'agy_acp_server_1.5.22'
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: 2,
        agentInfo: { name: 'antigravity-acp', title: 'Google Antigravity', version },
        agentCapabilities: {
          loadSession: true,
          _meta: { antigravity: { systemPrompt: { append: true } } }
        }
      }
    })
    return
  }
  if (msg.method === 'authenticate') {
    if (mode === 'unauth') {
      write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Authentication required' } })
    } else {
      authenticated = true
      write({ jsonrpc: '2.0', id: msg.id, result: {} })
    }
    return
  }
  if (msg.method === 'session/new') {
    if (mode === 'require-auth' && !authenticated) {
      write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Authentication required' } })
      return
    }
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: { sessionId: 'sess-1', configOptions: configOptions() }
    })
    return
  }
  if (msg.method === 'session/resume') {
    if (mode === 'load-fallback') {
      write({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } })
      return
    }
    write({ jsonrpc: '2.0', id: msg.id, result: { configOptions: configOptions() } })
    return
  }
  if (msg.method === 'session/load') {
    write({ jsonrpc: '2.0', id: msg.id, result: { configOptions: configOptions() } })
    return
  }
  if (msg.method === 'session/close') {
    write({ jsonrpc: '2.0', id: msg.id, result: {} })
    return
  }
  if (msg.method === 'session/set_config_option') {
    if (msg.params.configId === 'model') currentModel = msg.params.value
    if (msg.params.configId === 'thought_level') currentEffort = msg.params.value
    write({ jsonrpc: '2.0', id: msg.id, result: { configOptions: configOptions() } })
    return
  }
  if (msg.method === 'session/cancel') {
    if (pendingPromptId !== null) {
      const id = pendingPromptId
      pendingPromptId = null
      write({ jsonrpc: '2.0', id, result: { stopReason: 'cancelled' } })
    }
    return
  }
  if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id
    pendingSessionId = msg.params.sessionId
    if (mode === 'rpc-error') {
      const id = pendingPromptId
      pendingPromptId = null
      write({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: 'SECRET_PROVIDER_INTERNAL_DETAIL' }
      })
      return
    }
    if (mode === 'model-echo') {
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: pendingSessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: currentModel }
          }
        }
      })
      const id = pendingPromptId
      pendingPromptId = null
      write({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
      return
    }
    if (mode === 'read-outside') {
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: pendingSessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'read-1',
            title: 'Read file',
            kind: process.env.OUTSIDE_KIND || 'read',
            status: 'in_progress',
            locations: [{ path: process.env.OUTSIDE_PATH || '../secret.txt' }]
          }
        }
      })
      write({
        jsonrpc: '2.0',
        id: 'perm-1',
        method: 'session/request_permission',
        params: {
          sessionId: pendingSessionId,
          toolCall: {
            toolCallId: 'read-1',
            title: 'Read file',
            kind: process.env.OUTSIDE_KIND || 'read'
          },
          options: [
            { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
          ]
        }
      })
      return
    }
    if (mode === 'read-only-exec') {
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: pendingSessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'exec-1',
            title: 'Run command',
            kind: 'execute',
            status: 'in_progress',
            rawInput: { CommandLine: 'git ls-files' }
          }
        }
      })
      write({
        jsonrpc: '2.0',
        id: 'perm-1',
        method: 'session/request_permission',
        params: {
          sessionId: pendingSessionId,
          toolCall: {
            toolCallId: 'exec-1',
            title: 'Run command',
            kind: 'execute',
            rawInput: { CommandLine: 'git ls-files' }
          },
          options: [
            { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
          ]
        }
      })
      return
    }
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: pendingSessionId,
        update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Plan' } }
      }
    })
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: pendingSessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hel' } }
      }
    })
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: pendingSessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lo' } }
      }
    })
    if (mode === 'hang') return
    if (mode === 'json') {
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: pendingSessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '\\n\`\`\`json\\n{"ok":true}\\n\`\`\`' }
          }
        }
      })
      const id = pendingPromptId
      pendingPromptId = null
      write({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
      return
    }
    const targetPath = mode === 'outside' ? '../outside.txt' : 'inside.txt'
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: pendingSessionId,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tool-1',
          title: 'Edit file',
          kind: 'edit',
          status: 'in_progress',
          locations: [{ path: targetPath }]
        }
      }
    })
    write({
      jsonrpc: '2.0',
      id: 'perm-1',
      method: 'session/request_permission',
      params: {
        sessionId: pendingSessionId,
        toolCall: {
          toolCallId: 'tool-1',
          title: 'Edit file',
          kind: 'edit',
          locations: [{ path: targetPath }]
        },
        options: [
          { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
        ]
      }
    })
    return
  }
  if (msg.id === 'perm-1' && msg.result) {
    const allowed = msg.result.outcome && msg.result.outcome.optionId === 'allow'
    const toolCallId =
      mode === 'read-outside' ? 'read-1' : mode === 'read-only-exec' ? 'exec-1' : 'tool-1'
    write({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: pendingSessionId,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: allowed ? 'completed' : 'failed',
          content: [{ type: 'diff', path: 'inside.txt', oldText: 'a', newText: 'b' }]
        }
      }
    })
    const id = pendingPromptId
    pendingPromptId = null
    write({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
  }
})
`

interface RecordedMessage {
  method: string
  id?: string
  params: Record<string, unknown>
}

async function withFakeAgy(
  mode: string,
  run: (runtime: AntigravityProcess, dir: string) => Promise<void>,
  env: NodeJS.ProcessEnv = {}
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'cubit-agy-test-'))
  const script = join(dir, 'agy.cjs')
  await writeFile(script, fakeAgyScript)
  const runtime = new AntigravityProcess({
    executable: process.execPath,
    args: [script],
    env: { ...process.env, ...env, FAKE_AGY_MODE: mode },
    homeDirectory: dir
  })
  try {
    await run(runtime, dir)
  } finally {
    await runtime.stop()
    await rm(dir, { recursive: true, force: true })
  }
}

test('Antigravity reads exactly the attached files without asking', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-agy-attached-'))
  const attached = join(directory, '0-startup.log')
  const neighbor = join(directory, '1-other.log')
  await writeFile(attached, 'error')
  await writeFile(neighbor, 'secret')
  const attempt = async (
    kind: string,
    path: string
  ): Promise<{ asked: boolean; status: unknown }> => {
    const messages: RecordedMessage[] = []
    await withFakeAgy(
      'read-outside',
      async (runtime, cwd) => {
        const thread = await runtime.openThread({
          cwd,
          approvalPolicy: 'never',
          sandbox: 'workspace-write'
        })
        const done = new Promise<void>((resolve) => {
          runtime.onMessage((raw) => {
            const message = raw as RecordedMessage
            messages.push(message)
            if (message.method === 'turn/completed') resolve()
            return false
          })
        })
        await runtime.startTurn({
          threadId: thread.id,
          cwd,
          input: [{ type: 'text', text: 'Read' }],
          readableFiles: [attached]
        })
        await done
      },
      { OUTSIDE_KIND: kind, OUTSIDE_PATH: path }
    )
    const item = messages.find(({ method }) => method === 'item/completed')?.params.item
    return {
      asked: messages.some(({ method }) => method.endsWith('/requestApproval')),
      status: (item as { status?: unknown } | undefined)?.status
    }
  }
  try {
    const [read, search, folder, other, write] = await Promise.all([
      attempt('read', attached),
      attempt('search', attached),
      attempt('search', directory),
      attempt('read', neighbor),
      attempt('edit', attached)
    ])
    assert.deepEqual(read, { asked: false, status: 'completed' })
    assert.deepEqual(search, { asked: false, status: 'completed' })
    assert.deepEqual(folder, { asked: false, status: 'declined' })
    assert.deepEqual(other, { asked: false, status: 'declined' })
    assert.deepEqual(write, { asked: false, status: 'declined' })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('AntigravityProcess rejects unsupported versions even without a probe', async () => {
  await withFakeAgy('old', async (runtime, dir) => {
    await assert.rejects(
      runtime.openThread({ cwd: dir, approvalPolicy: 'on-request', sandbox: 'read-only' }),
      /or newer is required/
    )
  })
})

test('interrupt during model setup prevents prompt dispatch', { timeout: 10000 }, async () => {
  await withFakeAgy('model-echo', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only',
      model: 'gemini-3-flash'
    })
    const messages: RecordedMessage[] = []
    const done = new Promise<void>((resolve) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
    })
    const turn = await runtime.startTurn({
      threadId: thread.id,
      cwd: dir,
      input: [{ type: 'text', text: 'cancel me' }]
    })
    await runtime.interruptTurn(thread.id, turn.id)
    await done
    assert.deepEqual(
      messages.map(({ method }) => method),
      ['turn/completed']
    )
    assert.equal((messages[0].params.turn as { status: string }).status, 'interrupted')
  })
})

test('AntigravityProcess probes version, authentication, and models over ACP', async () => {
  await withFakeAgy('ok', async (runtime) => {
    const result = await runtime.probe(new AbortController().signal)
    assert.equal(result.version, '1.5.22')
    assert.equal(result.authenticated, true)
    assert.equal(result.models.length, 2)
    assert.deepEqual(result.models[0].efforts, ['low', 'medium', 'high'])
    assert.equal(result.models[0].defaultEffort, 'medium')
  })

  await withFakeAgy('unauth', async (runtime) => {
    const result = await runtime.probe(new AbortController().signal)
    assert.equal(result.authenticated, false)
    assert.deepEqual(result.models, [])
  })

  await withFakeAgy('old', async (runtime) => {
    await assert.rejects(
      runtime.probe(new AbortController().signal),
      /Antigravity 1\.5\.1 or newer is required/
    )
  })
})

test('AntigravityProcess streams text, thoughts, tools, and approvals during a Turn', async () => {
  await withFakeAgy('ok', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.id) setImmediate(() => runtime.approve(message.id!))
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'Go' }],
          model: 'gemini-3-flash',
          effort: 'high'
        })
        .catch(reject)
    })

    const deltas = messages
      .filter(({ method }) => method === 'item/agentMessage/delta')
      .map(({ params }) => params.delta)
    assert.deepEqual(deltas, ['Hel', 'lo'])
    assert.ok(messages.some(({ method }) => method === 'item/reasoning/summaryTextDelta'))
    assert.ok(messages.some(({ method }) => method === 'item/fileChange/requestApproval'))
    const completed = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
    assert.equal(completed.find(({ id }) => id === 'tool-1')?.status, 'completed')
    assert.equal(completed.find(({ type }) => type === 'agentMessage')?.text, 'Hello')
    const turnDone = messages.find(({ method }) => method === 'turn/completed')
    assert.equal((turnDone?.params.turn as { status: string }).status, 'completed')
  })
})

test('AntigravityProcess blocks out-of-workspace edits and supports turn/interrupt', async () => {
  await withFakeAgy('outside', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'Edit outside' }]
        })
        .catch(reject)
    })
    assert.ok(!messages.some(({ method }) => method === 'item/fileChange/requestApproval'))
    const toolDone = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
      .find(({ id }) => id === 'tool-1')
    assert.equal(toolDone?.status, 'declined')
  })

  await withFakeAgy('hang', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    let turnId = ''
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'item/agentMessage/delta' && turnId) {
          void runtime.interruptTurn(thread.id, turnId)
        }
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({ threadId: thread.id, cwd: dir, input: [{ type: 'text', text: 'Wait' }] })
        .then((turn) => {
          turnId = turn.id
        })
        .catch(reject)
    })
    const turnDone = messages.find(({ method }) => method === 'turn/completed')
    assert.equal((turnDone?.params.turn as { status: string }).status, 'interrupted')
  })
})

test('AntigravityProcess extracts JSON output when outputSchema is provided', async () => {
  await withFakeAgy('json', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'Return JSON' }],
          outputSchema: { type: 'object', properties: { ok: { type: 'boolean' } } }
        })
        .catch(reject)
    })
    const agentMessage = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
      .find(({ type }) => type === 'agentMessage')
    assert.equal(agentMessage?.text, '{"ok":true}')
  })
})

test('version parsing and minimum release check follow Antigravity 1.5.1+ rules', () => {
  assert.equal(parseAntigravityVersion('agy_acp_server_1.5.22'), '1.5.22')
  assert.equal(parseAntigravityVersion('v1.5.1'), '1.5.1')
  assert.equal(isAntigravitySupportedVersion('1.5.1'), true)
  assert.equal(isAntigravitySupportedVersion('agy_acp_server_1.5.22'), true)
  assert.equal(isAntigravitySupportedVersion('1.5.0'), false)
  assert.equal(isAntigravitySupportedVersion('1.4.9'), false)
})

test('extractAntigravityModels reads model list and thinking levels from ACP session setup', () => {
  const models = extractAntigravityModels({
    sessionId: 'sess-1',
    configOptions: [
      {
        id: 'model',
        category: 'model',
        type: 'select',
        currentValue: 'gemini-3.1-pro',
        options: [
          { value: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
          {
            group: 'Partner',
            options: [{ value: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' }]
          }
        ]
      },
      {
        id: 'thought_level',
        category: 'thought_level',
        type: 'select',
        currentValue: 'medium',
        options: [
          { value: 'low', name: 'Low' },
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' }
        ]
      }
    ]
  })
  assert.equal(models.length, 2)
  assert.deepEqual(
    models.map((model) => [model.id, model.name, model.efforts, model.defaultEffort]),
    [
      ['gemini-3.1-pro', 'Gemini 3.1 Pro', ['low', 'medium', 'high'], 'medium'],
      ['claude-sonnet-4-6', 'Claude Sonnet 4.6', ['low', 'medium', 'high'], 'medium']
    ]
  )
})

test('parseAntigravityUsageOutput maps multi-group agy usage --json output', () => {
  const allowance = parseAntigravityUsageOutput(
    JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini',
              buckets: [
                {
                  id: 'g-5h',
                  window: '5h',
                  remaining_fraction: 0.75,
                  reset_time: '2026-12-13T12:00:00Z'
                },
                {
                  id: 'g-w',
                  window: 'weekly',
                  remaining_fraction: 0.9,
                  reset_time: '2026-12-20T00:00:00Z'
                }
              ]
            },
            {
              name: 'Claude / GPT',
              buckets: [
                {
                  id: 'c-5h',
                  window: '5h',
                  remaining_fraction: 0.5,
                  reset_time: '1970-01-01T00:00:00Z'
                }
              ]
            }
          ]
        }
      }
    })
  )
  assert.ok(allowance?.rateLimitsByLimitId)
  assert.equal(allowance.rateLimitsByLimitId.Gemini.primary?.usedPercent, 25)
  assert.equal(allowance.rateLimitsByLimitId.Gemini.primary?.windowDurationMins, 300)
  assert.equal(allowance.rateLimitsByLimitId.Gemini.secondary?.usedPercent, 10)
  assert.equal(allowance.rateLimitsByLimitId.Gemini.secondary?.windowDurationMins, 10080)
  assert.equal(allowance.rateLimitsByLimitId['Claude / GPT'].primary?.usedPercent, 50)
  assert.equal(allowance.rateLimitsByLimitId['Claude / GPT'].primary?.resetsAt, null)
})

test('listAntigravitySkills applies project and global priority order', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cubit-agy-skills-'))
  try {
    const userHome = join(dir, 'user')
    const geminiHome = join(dir, 'home')
    const cwd = join(dir, 'repo')
    const writeSkill = async (base: string, name: string, description: string): Promise<void> => {
      const skillDir = join(base, name)
      await mkdir(skillDir, { recursive: true })
      await writeFile(
        join(skillDir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`
      )
    }
    await writeSkill(join(userHome, '.agents', 'skills'), 'shared', 'user-agents')
    await writeSkill(join(userHome, '.agents', 'skills'), 'global-agent-skill', 'from ~/.agents')
    await writeSkill(join(geminiHome, 'config', 'skills'), 'shared', 'global')
    await writeSkill(join(cwd, '.agents', 'skills'), 'shared', 'agents')
    await writeSkill(join(cwd, '.gemini', 'skills'), 'shared', 'gemini')
    await writeSkill(join(cwd, '.agent', 'skills'), 'repo-only', 'from .agent')

    await mkdir(join(geminiHome, 'config'), { recursive: true })
    await writeFile(
      join(geminiHome, 'config', 'skills.json'),
      JSON.stringify({ entries: [{ path: '~/custom-skills' }] })
    )
    await writeSkill(join(userHome, 'custom-skills'), 'tilde-skill', 'from tilde skills.json')

    const result = await listAntigravitySkills(cwd, geminiHome, userHome)
    const byName = new Map(result.map((skill) => [skill.name, skill]))
    assert.equal(byName.get('shared')?.description, 'gemini')
    assert.equal(byName.get('repo-only')?.description, 'from .agent')
    assert.equal(byName.get('global-agent-skill')?.description, 'from ~/.agents')
    assert.equal(byName.get('tilde-skill')?.description, 'from tilde skills.json')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('provider updates detect native Antigravity CLI installations', () => {
  assert.deepEqual(
    installMethod('antigravity', 'C:\\Users\\PC\\AppData\\Local\\agy\\bin\\agy.exe', 'win32'),
    { kind: 'antigravity-native' }
  )
  assert.deepEqual(installMethod('antigravity', '/home/user/.local/bin/agy', 'linux'), {
    kind: 'antigravity-native'
  })
  assert.equal(installMethod('antigravity', '/usr/local/bin/agy', 'darwin'), null)
})

test('AntigravityProcess authenticates before session/new when probe was not called', async () => {
  await withFakeAgy('require-auth', async (runtime, dir) => {
    const started = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    assert.equal(started.id, 'sess-1')
  })
})

test('AntigravityProcess resumes via session/resume and falls back to session/load without sessionId in response', async () => {
  await withFakeAgy('ok', async (runtime, dir) => {
    const resumed = await runtime.openThread({
      threadId: 'sess-existing',
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    assert.equal(resumed.id, 'sess-existing')
  })

  await withFakeAgy('load-fallback', async (runtime, dir) => {
    const loaded = await runtime.openThread({
      threadId: 'sess-loaded',
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    assert.equal(loaded.id, 'sess-loaded')
  })
})

test('AntigravityProcess forgets the longest unused Threads, which it can resume', async () => {
  await withFakeAgy('ok', async (runtime, dir) => {
    const open = (threadId: string): Promise<unknown> =>
      runtime.openThread({ threadId, cwd: dir, approvalPolicy: 'never', sandbox: 'read-only' })
    for (let index = 0; index < 50; index++) await open(`thread-${index}`)
    await open('thread-0')
    await open('latest')
    const threads = [...runtime['threads'].keys()]
    assert.equal(threads.length, 50)
    assert.deepEqual(
      ['thread-0', 'thread-1', 'latest'].map((id) => threads.includes(id)),
      [true, false, true]
    )
  })
})

test('AntigravityProcess rejects requests when stopped', async () => {
  const runtime = new AntigravityProcess({
    executable: process.execPath,
    env: process.env,
    homeDirectory: tmpdir()
  })
  await runtime.stop()
  await assert.rejects(
    runtime.openThread({ cwd: tmpdir(), approvalPolicy: 'on-request', sandbox: 'read-only' }),
    /Provider is stopped\./
  )
})

test('AntigravityProcess applies model from thread/start, blocks outside reads, forwards read-only execute approvals, and masks RPC errors', async () => {
  await withFakeAgy('model-echo', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only',
      model: 'gemini-3-flash'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'Which model?' }]
        })
        .catch(reject)
    })
    const completed = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
      .find(({ type }) => type === 'agentMessage')
    assert.equal(completed?.text, 'gemini-3-flash')
  })

  await withFakeAgy('read-outside', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'Read outside' }]
        })
        .catch(reject)
    })
    const toolDone = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
      .find(({ id }) => id === 'read-1')
    assert.equal(toolDone?.status, 'declined')
  })

  await withFakeAgy('read-only-exec', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'item/commandExecution/requestApproval' && message.id) {
          setImmediate(() => runtime.approve(message.id!))
        }
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({
          threadId: thread.id,
          cwd: dir,
          input: [{ type: 'text', text: 'List repo files' }]
        })
        .catch(reject)
    })
    const approval = messages.find(
      ({ method }) => method === 'item/commandExecution/requestApproval'
    )
    assert.ok(approval)
    assert.deepEqual(approval.params.commandActions, [{ type: 'unknown', command: 'git ls-files' }])
    const toolDone = messages
      .filter(({ method }) => method === 'item/completed')
      .map(({ params }) => params.item as Record<string, unknown>)
      .find(({ id }) => id === 'exec-1')
    assert.equal(toolDone?.status, 'completed')
  })

  await withFakeAgy('rpc-error', async (runtime, dir) => {
    const thread = await runtime.openThread({
      cwd: dir,
      approvalPolicy: 'on-request',
      sandbox: 'read-only'
    })
    const messages: RecordedMessage[] = []
    await new Promise<void>((resolve, reject) => {
      runtime.onMessage((raw) => {
        const message = raw as RecordedMessage
        messages.push(message)
        if (message.method === 'turn/completed') resolve()
        return true
      })
      void runtime
        .startTurn({ threadId: thread.id, cwd: dir, input: [{ type: 'text', text: 'Fail' }] })
        .catch(reject)
    })
    const turnDone = messages.find(({ method }) => method === 'turn/completed')
    const errorMessage = (turnDone?.params.turn as { error: { message: string } | null }).error
      ?.message
    assert.ok(errorMessage)
    assert.equal(errorMessage.includes('SECRET_PROVIDER_INTERNAL_DETAIL'), false)
    assert.match(errorMessage, /RPC -32603/)
  })
})

test('extractCommandActions classifies directory listing tools as listFiles', () => {
  const listDirTool: TrackedAcpToolCall = {
    toolCallId: 'list-1',
    title: 'list_dir',
    kind: 'search',
    status: 'completed',
    rawInput: { DirectoryPath: 'src' },
    locations: ['src'],
    isMcp: false
  }
  assert.deepEqual(extractCommandActions(listDirTool), [
    { type: 'listFiles', command: 'list_dir src', path: 'src' }
  ])
  const searchTool: TrackedAcpToolCall = {
    toolCallId: 'grep-1',
    title: 'grep_search',
    kind: 'search',
    status: 'completed',
    rawInput: { Query: 'Antigravity', SearchPath: 'src' },
    locations: ['src'],
    isMcp: false
  }
  assert.deepEqual(extractCommandActions(searchTool), [
    { type: 'search', command: 'grep_search src', path: 'src', query: 'Antigravity' }
  ])
})

test('allowing a request once never picks a lasting permission or a rejection', () => {
  const options = (...kinds: string[]): Parameters<typeof acpPermissionOutcome>[0] =>
    kinds.map((kind) => ({ optionId: kind, kind }))
  const cancelled = { outcome: { outcome: 'cancelled' } }
  assert.deepEqual(
    acpPermissionOutcome(options('reject_once', 'allow_always', 'allow_once'), true),
    {
      outcome: { outcome: 'selected', optionId: 'allow_once' }
    }
  )
  assert.deepEqual(acpPermissionOutcome(options('reject_once', 'allow_always'), true), cancelled)
  assert.deepEqual(acpPermissionOutcome(options('allow_once'), false), cancelled)
})
