import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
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
import {
  acpToolItem,
  extractCommandActions as antigravityCommandActions,
  extractToolCwd as antigravityToolCwd,
  permissionToolCall as antigravityPermissionToolCall
} from '../../../src/main/providers/antigravity/antigravityItems.ts'
import {
  commandActions as claudeCommandActions,
  toolItem as claudeToolItem
} from '../../../src/main/providers/claudeCode/claudeCodeItems.ts'
import {
  commandActions as openCodeCommandActions,
  mergeTool as mergeOpenCodeTool,
  toolItem as openCodeToolItem
} from '../../../src/main/providers/openCode/openCodeItems.ts'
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

    // Ending the Turn declines anything still open.
    harness.emit({
      method: 'turn/completed',
      params: { threadId: 'thread', turn: { id: 'turn', status: 'completed', error: null } }
    })
    await harness.conversation.whenFinished()
    const closed = harness.latest().turns[0].activities.find(({ id }) => id === second.id)!
    assert.equal(closed.status, 'declined')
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

    const fileActivity = harness
      .latest()
      .turns[0].activities.find(({ type }) => type === 'fileChange')!
    const perm = harness.latest().turns[0].activities.find(({ type }) => type === 'permission')!
    assert.equal(perm.title, 'Change files')
    assert.equal(perm.permissionOperation?.kind, 'fileChange')
    assert.equal(perm.permissionOperation?.directory, resolve(harness.workspace))
    assert.deepEqual(perm.permissionOperation?.paths, [
      { path: 'src/first.ts', outsideWorkspace: false },
      { path: '../outside.txt', outsideWorkspace: true }
    ])
    assert.equal(perm.permissionOperation?.explanation, 'Update files')
    assert.equal(perm.permissionOperation?.proposedChange?.activityId, fileActivity.id)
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
    assert.equal(perms.length, 4)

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

    // 4. Request without details never promotes explanation into command
    assert.equal(perms[3].title, 'Run command')
    assert.deepEqual(perms[3].permissionOperation, {
      kind: 'command',
      explanation: 'Run the unit tests'
    })
    assert.equal(hasPermissionOperationDetails(perms[3].permissionOperation!), false)
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})

test('permission operations work with test data from all four runtimes', async () => {
  const harness = await createHarness('alwaysAsk')
  try {
    const cwd = harness.workspace

    // 1. Codex: command + file change
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: {
          type: 'commandExecution',
          id: 'codex-cmd',
          command: 'pnpm test -- first-launch',
          cwd,
          status: 'inProgress',
          commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
        }
      }
    })
    harness.emit({
      id: 'codex-1',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: 'codex-cmd',
        cwd,
        reason: 'Codex test run',
        commandActions: [{ type: 'unknown', command: 'pnpm test -- first-launch' }]
      }
    })

    // 2. Claude Code: Bash + Write + MCP tool from claudeCodeItems
    const claudeBash = {
      type: 'tool_use' as const,
      id: 'claude-bash',
      name: 'Bash',
      input: { command: 'pnpm typecheck', description: 'Check types' }
    }
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: claudeToolItem(claudeBash, cwd, 'inProgress')
      }
    })
    harness.emit({
      id: 'claude-1',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: claudeBash.id,
        cwd,
        reason: 'Check types',
        commandActions: claudeCommandActions(claudeBash)
      }
    })

    const claudeWrite = {
      type: 'tool_use' as const,
      id: 'claude-write',
      name: 'Write',
      input: { file_path: 'inside.txt', content: 'x' }
    }
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: claudeToolItem(claudeWrite, cwd, 'inProgress')
      }
    })
    harness.emit({
      id: 'claude-2',
      method: 'item/fileChange/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: claudeWrite.id
      }
    })

    const claudeMcp = {
      type: 'tool_use' as const,
      id: 'claude-mcp',
      name: 'mcp__docs__search',
      input: { q: 'x' }
    }
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: claudeToolItem(claudeMcp, cwd, 'inProgress')
      }
    })
    harness.emit({
      id: 'claude-3',
      method: 'item/permissions/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: claudeMcp.id
      }
    })

    // 3. OpenCode: write + bash from openCodeItems
    const ocWrite = mergeOpenCodeTool(
      mergeOpenCodeTool(undefined, {
        sessionUpdate: 'tool_call',
        toolCallId: 'oc-write',
        title: 'write',
        kind: 'edit',
        status: 'pending',
        rawInput: {}
      }),
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'oc-write',
        title: 'write',
        kind: 'edit',
        status: 'in_progress',
        rawInput: { filePath: 'inside.txt', content: 'x' }
      }
    )
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: openCodeToolItem(ocWrite, cwd, 'inProgress')
      }
    })
    harness.emit({
      id: 'oc-1',
      method: 'item/fileChange/requestApproval',
      params: { threadId: 'thread', turnId: 'turn', itemId: ocWrite.id }
    })

    const ocRead = mergeOpenCodeTool(undefined, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'oc-read',
      title: 'read',
      kind: 'read',
      status: 'in_progress',
      rawInput: { filePath: '../secret.txt' }
    })
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: openCodeToolItem(ocRead, cwd, 'inProgress')
      }
    })
    harness.emit({
      id: 'oc-2',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: ocRead.id,
        cwd,
        commandActions: openCodeCommandActions(ocRead)
      }
    })

    // 4. Antigravity: execute + edit from antigravityItems
    const agyExec = antigravityPermissionToolCall(undefined, {
      sessionId: 's1',
      toolCall: {
        toolCallId: 'agy-exec',
        title: 'Run command',
        kind: 'execute',
        rawInput: { CommandLine: 'git ls-files' }
      },
      options: []
    })
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: acpToolItem(agyExec, cwd)
      }
    })
    harness.emit({
      id: 'agy-1',
      method: 'item/commandExecution/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: agyExec.toolCallId,
        cwd: antigravityToolCwd(agyExec, cwd),
        commandActions: antigravityCommandActions(agyExec)
      }
    })

    const agyEdit = {
      ...antigravityPermissionToolCall(undefined, {
        sessionId: 's1',
        toolCall: {
          toolCallId: 'agy-edit',
          title: 'Edit file',
          kind: 'edit',
          locations: [{ path: 'inside.txt' }]
        },
        options: []
      }),
      content: [{ type: 'diff', path: 'inside.txt', oldText: 'a', newText: 'b' }]
    }
    harness.emit({
      method: 'item/started',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        item: acpToolItem(agyEdit, cwd)
      }
    })
    harness.emit({
      id: 'agy-2',
      method: 'item/fileChange/requestApproval',
      params: {
        threadId: 'thread',
        turnId: 'turn',
        itemId: agyEdit.toolCallId
      }
    })

    await harness.conversation.flush()
    const byId = new Map(
      harness
        .latest()
        .turns[0].activities.filter(({ type }) => type === 'permission')
        .map((activity) => [activity.providerItemId, activity])
    )

    assert.equal(byId.get('codex-1')?.permissionOperation?.command, 'pnpm test -- first-launch')
    assert.equal(byId.get('codex-1')?.permissionOperation?.explanation, 'Codex test run')

    assert.equal(byId.get('claude-1')?.permissionOperation?.command, 'pnpm typecheck')
    assert.equal(byId.get('claude-1')?.permissionOperation?.explanation, 'Check types')
    assert.deepEqual(byId.get('claude-2')?.permissionOperation?.paths, [
      { path: 'inside.txt', outsideWorkspace: false }
    ])
    assert.match(byId.get('claude-2')?.permissionOperation?.proposedChange?.diff ?? '', /\+x/)
    assert.equal(byId.get('claude-3')?.title, 'docs: search')

    assert.deepEqual(byId.get('oc-1')?.permissionOperation?.paths, [
      { path: 'inside.txt', outsideWorkspace: false }
    ])
    assert.match(byId.get('oc-1')?.permissionOperation?.proposedChange?.diff ?? '', /\+x/)
    assert.equal(byId.get('oc-2')?.title, 'Read outside the working directory')
    assert.deepEqual(byId.get('oc-2')?.permissionOperation?.paths, [
      { path: '../secret.txt', outsideWorkspace: true }
    ])

    assert.equal(byId.get('agy-1')?.permissionOperation?.command, 'git ls-files')
    assert.deepEqual(byId.get('agy-2')?.permissionOperation?.paths, [
      { path: 'inside.txt', outsideWorkspace: false }
    ])
    assert.match(byId.get('agy-2')?.permissionOperation?.proposedChange?.diff ?? '', /-a\n\+b/)
  } finally {
    await rm(harness.workspace, { recursive: true, force: true })
  }
})
