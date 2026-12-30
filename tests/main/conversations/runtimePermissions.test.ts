import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { Conversation, ConversationPermission } from '../../../src/shared/conversations.ts'
import {
  hasPermissionOperationDetails,
  permissionDecisionLabel,
  permissionOperationTitle
} from '../../../src/shared/permissionOperation.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { AntigravityProcess } from '../../../src/main/providers/antigravity/AntigravityProcess.ts'
import { ClaudeCodeTurn } from '../../../src/main/providers/claudeCode/ClaudeCodeTurn.ts'
import { OpenCodeProcess } from '../../../src/main/providers/openCode/OpenCodeProcess.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { isInsideWorkspace } from '../../../src/main/repository/isInsideWorkspace.ts'

test('workspace containment follows links and accepts names that start with dots', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-containment-'))
  const workspace = join(root, 'workspace')
  const outside = join(root, 'outside')
  try {
    await mkdir(workspace)
    await mkdir(outside)
    await symlink(outside, join(workspace, 'link'), 'junction')
    assert.equal(isInsideWorkspace(workspace, 'src/new.ts'), true)
    assert.equal(isInsideWorkspace(workspace, '..config'), true)
    assert.equal(isInsideWorkspace(workspace, '.'), true)
    assert.equal(isInsideWorkspace(workspace, '../outside'), false)
    assert.equal(isInsideWorkspace(workspace, 'link/new.ts'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/** Sends one approval request during a Turn and reports how the Conversation answered it. */
async function answer(
  permission: ConversationPermission,
  method: string,
  params: object,
  changedPaths: string[] = []
): Promise<'approved' | 'declined' | 'pending'> {
  let listener: RuntimeMessageListener = () => false
  let result: 'approved' | 'declined' | 'pending' = 'pending'
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (next) => {
      listener = next
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    steerTurn: async () => 'unsupported',
    interruptTurn: async () => {},
    closeThread: async () => {},
    readContext: async () => {
      throw new Error('Not needed')
    },
    compactThread: async () => ({ status: 'unsupported' }),
    listSkills: async () => [],
    supportsDelegation: async () => false,
    approve: () => (result = 'approved'),
    decline: () => (result = 'declined'),
    declineElicitation: () => {},
    stop: async () => {}
  }
  const conversation = new RuntimeConversation(null, () => {})
  await conversation.send({
    prompt: 'Work',
    cwd: tmpdir(),
    connect: async () => ({ process }),
    permission
  })
  listener({
    method: 'item/started',
    params: {
      threadId: 'thread',
      turnId: 'turn',
      item: {
        type: 'fileChange',
        id: 'item',
        status: 'inProgress',
        changes: changedPaths.map((path) => ({ path, kind: { type: 'update' }, diff: '' }))
      }
    }
  })
  listener({
    id: 1,
    method,
    params: { threadId: 'thread', turnId: 'turn', itemId: 'item', ...params }
  })
  return result
}

test('approval requests follow the permission level', async () => {
  const command = 'item/commandExecution/requestApproval'
  const fileChange = 'item/fileChange/requestApproval'
  const read = (path: string): object => ({
    cwd: tmpdir(),
    commandActions: [{ type: 'read', command: 'Read', name: 'file', path }]
  })
  assert.equal(await answer('allowSafe', command, read('notes.txt')), 'approved')
  assert.equal(await answer('allowSafe', command, read('../secrets.txt')), 'pending')
  assert.equal(await answer('allowAll', command, read('../secrets.txt')), 'approved')
  const inside = ['notes.txt']
  assert.equal(await answer('allowSafe', fileChange, {}, inside), 'approved')
  assert.equal(await answer('allowSafe', fileChange, {}), 'pending')
  assert.equal(await answer('allowSafe', fileChange, {}, [...inside, '../notes.txt']), 'pending')
  assert.equal(await answer('allowSafe', fileChange, { grantRoot: '..' }, inside), 'pending')
  assert.equal(await answer('alwaysAsk', fileChange, {}, inside), 'pending')
  assert.equal(await answer('restricted', fileChange, {}), 'declined')
})

interface Harness {
  conversation: RuntimeConversation
  workspace: string
  emit: (message: unknown) => boolean
  decisions: Array<{ id: number | string; allow: boolean }>
  latest: () => Conversation
}

async function createHarness(
  permission: ConversationPermission,
  options: { cwd?: string; runId?: string } = {}
): Promise<Harness> {
  const workspace = options.cwd ?? (await mkdtemp(join(tmpdir(), 'cubit-perm-op-')))
  let listener: RuntimeMessageListener = () => false
  const decisions: Array<{ id: number | string; allow: boolean }> = []
  let snapshot!: Conversation
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (next) => {
      listener = next
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    steerTurn: async () => 'unsupported',
    interruptTurn: async () => {},
    closeThread: async () => {},
    readContext: async () => {
      throw new Error('Not needed')
    },
    compactThread: async () => ({ status: 'unsupported' }),
    listSkills: async () => [],
    supportsDelegation: async () => false,
    approve: (id) => {
      decisions.push({ id, allow: true })
    },
    decline: (id) => {
      decisions.push({ id, allow: false })
    },
    declineElicitation: () => {},
    stop: async () => {}
  }
  const conversation = new RuntimeConversation(null, (next) => {
    snapshot = next
  })
  await conversation.send({
    prompt: 'Work',
    cwd: workspace,
    connect: async () => ({ process }),
    permission,
    ...(options.runId
      ? {
          run: {
            id: options.runId,
            target: { providerId: 'codex', modelId: 'gpt-5', effort: null }
          }
        }
      : {})
  })
  return {
    conversation,
    workspace,
    emit: (message) => Boolean(listener(message)),
    decisions,
    latest: () => snapshot
  }
}

test('command approval records full command, directory, explanation, and separate decision', async () => {
  const harness = await createHarness('alwaysAsk')
  try {
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'commandExecution',
          id: 'cmd-1',
          command: 'pnpm test -- first-launch',
          cwd: harness.workspace,
          status: 'inProgress',
          commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
        }
      }
    })
    harness.emit({
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'cmd-1',
        cwd: '.',
        reason: 'Run the unit tests',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
      }
    })
    await harness.conversation.flush()

    const first = harness.latest().turns[0].activities.find(({ type }) => type === 'permission')!
    assert.equal(first.status, 'pending')
    assert.equal(first.title, 'Run command')
    assert.equal(first.detail, '')
    assert.equal(first.permissionDecision, undefined)
    assert.deepEqual(first.permissionOperation, {
      kind: 'command',
      command: 'pnpm test -- first-launch',
      directory: resolve(harness.workspace),
      explanation: 'Run the unit tests'
    })
    assert.equal(hasPermissionOperationDetails(first.permissionOperation!), true)

    await harness.conversation.respondToPermission(first.id, 'allowOnce')
    await harness.conversation.flush()

    const answered = harness.latest().turns[0].activities.find(({ id }) => id === first.id)!
    assert.equal(answered.status, 'completed')
    assert.equal(answered.title, 'Run command')
    assert.equal(answered.permissionDecision, 'allowOnce')
    assert.equal(permissionDecisionLabel(answered.permissionDecision!), 'Allowed once')
    assert.deepEqual(harness.decisions, [{ id: 1, allow: true }])

    // Allow once does not remember the command, so a repeat request asks again.
    harness.emit({
      id: 2,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'cmd-1',
        cwd: '.',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
      }
    })
    await harness.conversation.flush()
    const second = harness
      .latest()
      .turns[0].activities.filter(({ type }) => type === 'permission')[1]
    assert.equal(second.status, 'pending')
    assert.equal(second.title, 'Run command')

    // Ending the Turn expires open requests in history and declines them to the runtime.
    harness.emit({
      method: 'turn/completed',
      params: { threadId: 'thread', turn: { id: 'turn', status: 'completed', error: null } }
    })
    await harness.conversation.whenFinished()
    const closed = harness.latest().turns[0].activities.find(({ id }) => id === second.id)!
    assert.equal(closed.status, 'expired')
    assert.deepEqual(harness.decisions.at(-1), { id: 2, allow: false })
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})

test('allowForRun and deny save decisions separately without modifying the saved title', async () => {
  const runId = '11111111-1111-4111-8111-111111111111'
  const harness = await createHarness('alwaysAsk', { runId })
  try {
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'commandExecution',
          id: 'cmd-1',
          command: 'pnpm lint',
          cwd: harness.workspace,
          status: 'inProgress',
          commandActions: [{ type: 'unknown', command: 'pnpm lint' }]
        }
      }
    })
    harness.emit({
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'cmd-1',
        cwd: harness.workspace,
        commandActions: [{ type: 'unknown', command: 'pnpm lint' }]
      }
    })
    await harness.conversation.flush()
    const first = harness.latest().turns[0].activities.find(({ type }) => type === 'permission')!
    await harness.conversation.respondToPermission(first.id, 'allowForRun')
    await harness.conversation.flush()

    const allowedForRun = harness.latest().turns[0].activities.find(({ id }) => id === first.id)!
    assert.equal(allowedForRun.title, 'Run command')
    assert.equal(allowedForRun.permissionDecision, 'allowForRun')

    // Repeated identical command is remembered without mutating title.
    harness.emit({
      id: 2,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'cmd-1',
        cwd: harness.workspace,
        commandActions: [{ type: 'unknown', command: 'pnpm lint' }]
      }
    })
    await harness.conversation.flush()
    const remembered = harness
      .latest()
      .turns[0].activities.filter(({ type }) => type === 'permission')[1]
    assert.equal(remembered.status, 'completed')
    assert.equal(remembered.title, 'Run command')
    assert.equal(remembered.permissionDecision, 'allowForRun')

    // A different command asks again and can be denied.
    harness.emit({
      id: 3,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'cmd-2',
        command: 'rm -rf dist',
        cwd: harness.workspace
      }
    })
    await harness.conversation.flush()
    const third = harness
      .latest()
      .turns[0].activities.filter(({ type }) => type === 'permission')[2]
    await harness.conversation.respondToPermission(third.id, 'deny')
    await harness.conversation.flush()
    const denied = harness.latest().turns[0].activities.find(({ id }) => id === third.id)!
    assert.equal(denied.status, 'declined')
    assert.equal(denied.title, 'Run command')
    assert.equal(denied.permissionDecision, 'deny')
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})

test('file change approval records relative paths, outside markers, and proposed change diff', async () => {
  const harness = await createHarness('alwaysAsk')
  try {
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'fileChange',
          id: 'fc-1',
          status: 'inProgress',
          changes: [
            {
              path: join(harness.workspace, 'src', 'first.ts'),
              kind: { type: 'update' },
              diff: '@@ -1 +1 @@\n-old\n+new'
            },
            {
              path: '../outside.txt',
              kind: { type: 'add' },
              diff: '+secret'
            }
          ]
        }
      }
    })
    harness.emit({
      id: 1,
      method: 'item/fileChange/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'fc-1',
        reason: 'Update files'
      }
    })
    await harness.conversation.flush()

    const perm = harness.latest().turns[0].activities.find(({ type }) => type === 'permission')!
    assert.equal(perm.title, 'Change files')
    assert.equal(perm.permissionOperation?.kind, 'fileChange')
    assert.equal(perm.permissionOperation?.directory, resolve(harness.workspace))
    assert.deepEqual(perm.permissionOperation?.paths, [
      { path: 'src/first.ts', outsideWorkspace: false },
      { path: '../outside.txt', outsideWorkspace: true }
    ])
    assert.equal(perm.permissionOperation?.explanation, 'Update files')
    assert.equal(
      perm.permissionOperation?.proposedChange?.diff,
      'diff --git a/src/first.ts b/src/first.ts\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/../outside.txt b/../outside.txt\n+secret'
    )
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})

test('read outside workspace, named tool, and missing-details requests record accurate operations', async () => {
  const harness = await createHarness('alwaysAsk')
  try {
    // Read outside working directory
    harness.emit({
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'read-1',
        cwd: harness.workspace,
        reason: 'Inspect shared config',
        commandActions: [
          {
            type: 'read',
            command: 'Read ../secrets.txt',
            name: 'secrets.txt',
            path: '../secrets.txt'
          }
        ]
      }
    })

    // Named MCP tool
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'mcpToolCall',
          id: 'mcp-1',
          server: 'github',
          tool: 'create_issue',
          status: 'inProgress',
          arguments: { title: 'Bug' }
        }
      }
    })
    harness.emit({
      id: 2,
      method: 'item/permissions/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'mcp-1',
        reason: 'File the issue'
      }
    })

    // Named dynamic tool
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'dynamicToolCall',
          id: 'dyn-1',
          tool: 'WebFetch',
          status: 'inProgress',
          arguments: { url: 'https://example.com' }
        }
      }
    })
    harness.emit({
      id: 3,
      method: 'item/permissions/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'dyn-1'
      }
    })

    // Read outside working directory via null-path action in outside cwd
    harness.emit({
      id: 5,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'list-outside',
        cwd: '../outside-dir',
        commandActions: [{ type: 'listFiles', command: 'ls', path: null }]
      }
    })

    // Request with no details — only agent explanation
    harness.emit({
      id: 4,
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'missing-1',
        reason: 'Run the unit tests'
      }
    })

    await harness.conversation.flush()
    const perms = harness.latest().turns[0].activities.filter(({ type }) => type === 'permission')
    assert.equal(perms.length, 5)

    // 1. Read outside workspace
    assert.equal(perms[0].title, 'Read outside the working directory')
    assert.deepEqual(perms[0].permissionOperation, {
      kind: 'readOutsideWorkspace',
      command: 'Read ../secrets.txt',
      directory: resolve(harness.workspace),
      paths: [{ path: '../secrets.txt', outsideWorkspace: true }],
      explanation: 'Inspect shared config'
    })

    // 2. Named MCP tool
    assert.equal(perms[1].title, 'github: create_issue')
    assert.equal(perms[1].permissionOperation?.kind, 'tool')
    assert.equal(perms[1].permissionOperation?.toolName, 'github: create_issue')
    assert.equal(perms[1].permissionOperation?.explanation, 'File the issue')
    assert.equal(permissionOperationTitle(perms[1].permissionOperation!), 'github: create_issue')

    // 3. Named dynamic tool
    assert.equal(perms[2].title, 'WebFetch')
    assert.equal(perms[2].permissionOperation?.kind, 'tool')
    assert.equal(perms[2].permissionOperation?.toolName, 'WebFetch')

    // 4. Null-path listFiles with outside cwd is classified as Read outside the working directory
    assert.equal(perms[3].title, 'Read outside the working directory')
    assert.equal(perms[3].permissionOperation?.kind, 'readOutsideWorkspace')
    assert.deepEqual(perms[3].permissionOperation?.paths, [
      { path: '../outside-dir', outsideWorkspace: true }
    ])

    // 5. Request without details never promotes explanation into command
    assert.equal(perms[4].title, 'Run command')
    assert.deepEqual(perms[4].permissionOperation, {
      kind: 'command',
      explanation: 'Run the unit tests'
    })
    assert.equal(hasPermissionOperationDetails(perms[4].permissionOperation!), false)
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})

async function waitForPendingPermission(
  read: () => Conversation | undefined,
  seen: ReadonlySet<string>
): Promise<Conversation['turns'][number]['activities'][number]> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const match = read()
      ?.turns.at(-1)
      ?.activities.find(
        ({ id, type, status }) => type === 'permission' && status === 'pending' && !seen.has(id)
      )
    if (match) return match
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 20))
  }
  throw new Error('Timed out waiting for pending permission request')
}

test('permission operations work end-to-end across all four runtime adapters', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'cubit-four-runtimes-'))
  try {
    // 1. Codex protocol
    const codex = await createHarness('alwaysAsk', { cwd: workspace })
    codex.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'commandExecution',
          id: 'codex-cmd',
          command: 'pnpm test -- first-launch',
          cwd: workspace,
          status: 'inProgress',
          commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
        }
      }
    })
    codex.emit({
      id: 'codex-1',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'codex-cmd',
        cwd: workspace,
        reason: 'Codex test run',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
      }
    })
    await codex.conversation.flush()
    const codexPerm = codex.latest().turns[0].activities.find(({ type }) => type === 'permission')!
    assert.equal(codexPerm.title, 'Run command')
    assert.equal(codexPerm.permissionOperation?.command, 'pnpm test -- first-launch')
    assert.equal(codexPerm.permissionOperation?.directory, resolve(workspace))
    assert.equal(codexPerm.permissionOperation?.explanation, 'Codex test run')

    // 2. Claude Code adapter (ClaudeCodeTurn)
    const claudeScript = join(workspace, 'fake-claude.cjs')
    await writeFile(
      claudeScript,
      `const readline = require('node:readline')
const write = (v) => process.stdout.write(JSON.stringify(v) + '\\n')
const lines = readline.createInterface({ input: process.stdin })
let step = 0
lines.on('line', (line) => {
  const msg = JSON.parse(line)
  if (step++ === 0) {
    write({ type: 'system', subtype: 'init', session_id: 's1' })
    write({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: 'inside.txt', content: 'x' } }] } })
    write({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Write', input: { file_path: 'inside.txt', content: 'x' }, tool_use_id: 't1', description: 'Create file' } })
    return
  }
  if (msg.type === 'control_response' && msg.response.request_id === 'r1') {
    write({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } })
    write({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm2', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'pnpm typecheck', description: 'Check types' } }] } })
    write({ type: 'control_request', request_id: 'r2', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'pnpm typecheck', description: 'Check types' }, tool_use_id: 't2' } })
    return
  }
  if (msg.type === 'control_response' && msg.response.request_id === 'r2') {
    write({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } })
    write({ type: 'result', subtype: 'success', is_error: false, result: 'Done' })
  }
})
`
    )
    let claudeListener: RuntimeMessageListener = () => false
    let claudeTurn: ClaudeCodeTurn | undefined
    const claudeProcess: AgentRuntimeProcess = {
      running: true,
      onMessage: (next) => {
        claudeListener = next
        return () => {}
      },
      openThread: async () => ({ id: 'claude-thread' }),
      startTurn: async ({ threadId, cwd }) => {
        claudeTurn = new ClaudeCodeTurn({
          executable: process.execPath,
          args: [claudeScript],
          env: process.env,
          cwd,
          threadId,
          turnId: 'claude-turn',
          sandbox: 'workspace-write',
          content: [{ type: 'text', text: 'Go' }],
          structuredOutput: false,
          emit: (message) => Boolean(claudeListener(message)),
          onSessionStarted: () => {},
          onCompaction: () => {},
          onExit: () => {}
        })
        return { id: 'claude-turn', status: 'inProgress' }
      },
      steerTurn: async () => 'unsupported',
      interruptTurn: async () => claudeTurn?.interrupt(),
      closeThread: async () => {},
      readContext: async () => {
        throw new Error('Not needed')
      },
      compactThread: async () => ({ status: 'unsupported' }),
      listSkills: async () => [],
      supportsDelegation: async () => false,
      approve: (id) => {
        claudeTurn?.respond(String(id), true)
      },
      decline: (id) => {
        claudeTurn?.respond(String(id), false)
      },
      declineElicitation: () => {},
      stop: async () => {
        await claudeTurn?.stop()
      }
    }
    let claudeSnapshot: Conversation | undefined
    const claudeConv = new RuntimeConversation(null, (next) => {
      claudeSnapshot = next
    })
    await claudeConv.send({
      prompt: 'Work',
      cwd: workspace,
      connect: async () => ({ process: claudeProcess }),
      permission: 'alwaysAsk'
    })
    const claudeSeen = new Set<string>()
    const claudeFilePerm = await waitForPendingPermission(() => claudeSnapshot, claudeSeen)
    claudeSeen.add(claudeFilePerm.id)
    assert.equal(claudeFilePerm.title, 'Change files')
    assert.deepEqual(claudeFilePerm.permissionOperation?.paths, [
      { path: 'inside.txt', outsideWorkspace: false }
    ])
    assert.match(claudeFilePerm.permissionOperation?.proposedChange?.diff ?? '', /\+x/)
    assert.equal(claudeFilePerm.permissionOperation?.explanation, 'Create file')
    await claudeConv.respondToPermission(claudeFilePerm.id, 'allowOnce')

    const claudeCmdPerm = await waitForPendingPermission(() => claudeSnapshot, claudeSeen)
    assert.equal(claudeCmdPerm.title, 'Run command')
    assert.equal(claudeCmdPerm.permissionOperation?.command, 'pnpm typecheck')
    assert.equal(claudeCmdPerm.permissionOperation?.directory, resolve(workspace))
    assert.equal(claudeCmdPerm.permissionOperation?.explanation, 'Check types')
    await claudeConv.respondToPermission(claudeCmdPerm.id, 'allowOnce')
    await claudeConv.whenFinished()
    await claudeProcess.stop()

    // 3. OpenCode adapter (OpenCodeProcess)
    const openCodeScript = join(workspace, 'fake-opencode.cjs')
    await writeFile(
      openCodeScript,
      `const readline = require('node:readline')
const write = (v) => process.stdout.write(JSON.stringify(v) + '\\n')
const update = (u) => write({ method: 'session/update', params: { sessionId: 's1', update: u } })
let prompt = null
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') write({ id: msg.id, result: { agentInfo: { version: '1.19.6' } } })
  if (msg.method === 'session/new') write({ id: msg.id, result: { sessionId: 's1' } })
  if (msg.method === 'session/prompt') {
    prompt = msg.id
    update({ sessionUpdate: 'tool_call', toolCallId: 't2', title: 'write', kind: 'edit', status: 'pending', rawInput: {} })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', title: 'write', kind: 'edit', status: 'in_progress', rawInput: { filePath: 'inside.txt', content: 'x', description: 'Write helper' } })
    write({ id: 0, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 't2', kind: 'edit', rawInput: { filepath: 'inside.txt' } }, options: [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'reject', kind: 'reject_once' }] } })
    return
  }
  if (msg.id === 0 && msg.result) {
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't2', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'written' } }] })
    write({ id: prompt, result: { stopReason: 'end_turn' } })
  }
})
`
    )
    const openCodeRuntime = new OpenCodeProcess({
      executable: process.execPath,
      args: [openCodeScript],
      env: process.env
    })
    let openCodeSnapshot: Conversation | undefined
    const openCodeConv = new RuntimeConversation(null, (next) => {
      openCodeSnapshot = next
    })
    try {
      await openCodeConv.send({
        prompt: 'Work',
        cwd: workspace,
        connect: async () => ({ process: openCodeRuntime }),
        permission: 'alwaysAsk'
      })
      const ocPerm = await waitForPendingPermission(() => openCodeSnapshot, new Set())
      assert.equal(ocPerm.title, 'Change files')
      assert.deepEqual(ocPerm.permissionOperation?.paths, [
        { path: 'inside.txt', outsideWorkspace: false }
      ])
      assert.match(ocPerm.permissionOperation?.proposedChange?.diff ?? '', /\+x/)
      assert.equal(ocPerm.permissionOperation?.explanation, 'Write helper')
      await openCodeConv.respondToPermission(ocPerm.id, 'allowOnce')
      await openCodeConv.whenFinished()
    } finally {
      await openCodeRuntime.stop()
    }

    // 4. Antigravity adapter (AntigravityProcess) — matches antigravity.test.ts (no pre-approval diff)
    const agyScript = join(workspace, 'fake-agy.cjs')
    await writeFile(
      agyScript,
      `const readline = require('node:readline')
const write = (v) => process.stdout.write(JSON.stringify(v) + '\\n')
let promptId = null
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') write({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 2, agentInfo: { name: 'antigravity', version: '1.5.1' }, agentCapabilities: {} } })
  if (msg.method === 'authenticate') write({ jsonrpc: '2.0', id: msg.id, result: {} })
  if (msg.method === 'session/new') write({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'agy-s1', configOptions: [] } })
  if (msg.method === 'session/prompt') {
    promptId = msg.id
    write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'agy-s1', update: { sessionUpdate: 'tool_call', toolCallId: 'exec-1', title: 'Run command', kind: 'execute', status: 'in_progress', rawInput: { CommandLine: 'git ls-files' } } } })
    write({ jsonrpc: '2.0', id: 'perm-1', method: 'session/request_permission', params: { sessionId: 'agy-s1', toolCall: { toolCallId: 'exec-1', title: 'Run command', kind: 'execute', rawInput: { CommandLine: 'git ls-files' } }, options: [{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } })
    return
  }
  if (msg.id === 'perm-1' && msg.result) {
    write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'agy-s1', update: { sessionUpdate: 'tool_call_update', toolCallId: 'exec-1', status: 'completed' } } })
    write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'agy-s1', update: { sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: 'Edit file', kind: 'edit', status: 'in_progress', locations: [{ path: 'inside.txt' }] } } })
    write({ jsonrpc: '2.0', id: 'perm-2', method: 'session/request_permission', params: { sessionId: 'agy-s1', toolCall: { toolCallId: 'tool-1', title: 'Edit file', kind: 'edit', locations: [{ path: 'inside.txt' }] }, options: [{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } })
    return
  }
  if (msg.id === 'perm-2' && msg.result) {
    write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'agy-s1', update: { sessionUpdate: 'tool_call_update', toolCallId: 'tool-1', status: 'completed', content: [{ type: 'diff', path: 'inside.txt', oldText: 'a', newText: 'b' }] } } })
    write({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } })
  }
})
`
    )
    const agyRuntime = new AntigravityProcess({
      executable: process.execPath,
      args: [agyScript],
      env: process.env,
      homeDirectory: null
    })
    let agySnapshot: Conversation | undefined
    const agyConv = new RuntimeConversation(null, (next) => {
      agySnapshot = next
    })
    try {
      await agyConv.send({
        prompt: 'Work',
        cwd: workspace,
        connect: async () => ({ process: agyRuntime }),
        permission: 'alwaysAsk'
      })
      const agySeen = new Set<string>()
      const agyCmdPerm = await waitForPendingPermission(() => agySnapshot, agySeen)
      agySeen.add(agyCmdPerm.id)
      assert.equal(agyCmdPerm.title, 'Run command')
      assert.equal(agyCmdPerm.permissionOperation?.command, 'git ls-files')
      assert.equal(agyCmdPerm.permissionOperation?.directory, resolve(workspace))
      await agyConv.respondToPermission(agyCmdPerm.id, 'allowOnce')

      const agyEditPerm = await waitForPendingPermission(() => agySnapshot, agySeen)
      assert.equal(agyEditPerm.title, 'Change files')
      assert.deepEqual(agyEditPerm.permissionOperation?.paths, [
        { path: 'inside.txt', outsideWorkspace: false }
      ])
      assert.equal(agyEditPerm.permissionOperation?.proposedChange, undefined)
      await agyConv.respondToPermission(agyEditPerm.id, 'allowOnce')
      await agyConv.whenFinished()
    } finally {
      await agyRuntime.stop()
    }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('active Turn records its permission and stays unaffected when Conversation permission changes', async () => {
  let listener: RuntimeMessageListener = () => false
  const decisions: string[] = []
  const process: AgentRuntimeProcess = {
    running: true,
    onMessage: (next) => {
      listener = next
      return () => {}
    },
    openThread: async () => ({ id: 'thread' }),
    startTurn: async () => ({ id: 'turn', status: 'inProgress' }),
    steerTurn: async () => 'unsupported',
    interruptTurn: async () => {},
    closeThread: async () => {},
    readContext: async () => {
      throw new Error('Not needed')
    },
    compactThread: async () => ({ status: 'unsupported' }),
    listSkills: async () => [],
    supportsDelegation: async () => false,
    approve: () => decisions.push('approved'),
    decline: () => decisions.push('declined'),
    declineElicitation: () => {},
    stop: async () => {}
  }
  const conversation = new RuntimeConversation(null, () => {})
  await conversation.send({
    prompt: 'Work',
    cwd: tmpdir(),
    connect: async () => ({ process }),
    permission: 'alwaysAsk',
    rememberPermission: true
  })
  assert.equal(conversation.projection().permission, 'alwaysAsk')
  assert.equal(conversation.projection().turns[0].permission, 'alwaysAsk')

  listener({
    id: 1,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 'thread', turnId: 'turn', itemId: 'item', cwd: tmpdir() }
  })
  assert.equal(decisions.length, 0)
  assert.equal(conversation.pendingPermissions().length, 1)

  await conversation.selectPermission('allowAll')
  assert.equal(conversation.projection().permission, 'allowAll')
  assert.equal(conversation.projection().turns[0].permission, 'alwaysAsk')
  assert.equal(decisions.length, 0)
  assert.equal(conversation.pendingPermissions().length, 1)
})
