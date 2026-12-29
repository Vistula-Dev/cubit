import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ConversationPermission } from '../../../src/shared/conversations.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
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
