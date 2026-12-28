import { conversationSchema, type ConversationAPI } from '../../src/shared/conversations.ts'
import type { EditingAPI } from '../../src/shared/editing.ts'
import type { GitHubAPI, GitHubRequest } from '../../src/shared/integrations/github/contracts.ts'
import type { OperationsAPI } from '../../src/shared/operationReceipt.ts'

const invoke = jest.fn()
const exposeInMainWorld = jest.fn()
const on = jest.fn()
const removeListener = jest.fn()

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener }
}))

describe('Conversation preload boundary', () => {
  let conversations: ConversationAPI
  let editing: EditingAPI
  let github: GitHubAPI
  let operations: OperationsAPI

  beforeAll(async () => {
    await import('../../src/preload/index.ts')
    conversations = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].conversations
    editing = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].editing
    github = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].integrations.github
    operations = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].operations
  })

  beforeEach(() => invoke.mockReset())

  test('forwards context-menu events and removes its subscription', () => {
    const listener = jest.fn()
    const unsubscribe = editing.onContextMenu(listener)
    const receive = on.mock.calls.at(-1)![1]
    const menu = {
      id: crypto.randomUUID(),
      x: 12,
      y: 30,
      items: [{ type: 'action', label: 'Copy', enabled: true }]
    }
    receive({}, menu)
    receive({}, null)
    expect(listener.mock.calls).toEqual([[menu], [null]])
    unsubscribe()
    expect(removeListener).toHaveBeenCalledWith('editing:context-menu', receive)
  })

  test('forwards context-menu actions for main-process validation', async () => {
    const request = { action: 'menu' as const, menuId: crypto.randomUUID(), index: 0 }
    await editing.execute(request)
    expect(invoke).toHaveBeenCalledWith('editing:execute', request)
  })

  test('forwards repository branch discovery through the real preload boundary', async () => {
    const request = {
      action: 'repository',
      projectId: crypto.randomUUID(),
      remote: 'origin'
    } as const
    const reply = {
      ok: true,
      defaultBranch: 'dev',
      branches: ['dev', 'main'],
      mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
    }
    invoke.mockResolvedValue(reply)
    await expect(github.request(request)).resolves.toEqual(reply)
    expect(invoke).toHaveBeenCalledWith('integrations:github', request)
  })

  test('forwards a valid planning request with both model targets to the main process', async () => {
    const request = {
      action: 'startPlanning',
      workItemId: crypto.randomUUID(),
      estimateTarget: { providerId: 'opencode', modelId: 'estimator', effort: null },
      planningTarget: { providerId: 'codex', modelId: 'planner', effort: 'high' }
    } as const
    const now = new Date().toISOString()
    const conversation = conversationSchema.parse({
      id: crypto.randomUUID(),
      projectId: crypto.randomUUID(),
      workItemId: request.workItemId,
      title: 'Planning',
      titleIsCustom: false,
      selectedTurnId: null,
      status: 'idle',
      error: null,
      provider: { threadId: null, turnId: null },
      target: request.planningTarget,
      createdAt: now,
      updatedAt: now,
      turns: []
    })
    invoke.mockResolvedValue({ ok: true, conversation })

    await expect(conversations.request(request)).resolves.toEqual({ ok: true, conversation })
    expect(invoke).toHaveBeenCalledWith('conversations:request', request)
  })

  test('leaves validation to main and forwards its reply without cloning', async () => {
    const request = { action: 'unknownControl' } as unknown as GitHubRequest
    const failure = { ok: false, error: 'Invalid GitHub request.' }
    invoke.mockResolvedValue(failure)
    expect(await github.request(request)).toBe(failure)
    expect(invoke).toHaveBeenCalledWith('integrations:github', request)
  })
  test('preserves the main-process failure for valid requests', async () => {
    invoke.mockResolvedValue({ ok: false, error: 'Choose an available Model Target.' })
    await expect(
      conversations.request({ action: 'read', conversationId: crypto.randomUUID() })
    ).resolves.toEqual({ ok: false, error: 'Choose an available Model Target.' })
  })

  test('forwards operation requests and receipt changes', async () => {
    const request = { action: 'check', id: crypto.randomUUID() } as const
    const reply = { ok: false, error: 'This operation is no longer recorded.' }
    invoke.mockResolvedValue(reply)
    expect(await operations.request(request)).toBe(reply)
    expect(invoke).toHaveBeenCalledWith('operations:request', request)

    const listener = jest.fn()
    const unsubscribe = operations.onChanged(listener)
    const receive = on.mock.calls.at(-1)![1]
    receive({}, { receipts: [] })
    expect(listener.mock.calls).toEqual([[{ receipts: [] }]])
    unsubscribe()
    expect(removeListener).toHaveBeenCalledWith('operations:changed', receive)
  })
})
