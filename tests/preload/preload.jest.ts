import { conversationSchema, type ConversationAPI } from '../../src/shared/conversations.ts'
import type { EditingAPI } from '../../src/shared/editing.ts'
import type { GitHubAPI, GitHubRequest } from '../../src/shared/integrations/github/contracts.ts'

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

  beforeAll(async () => {
    await import('../../src/preload/index.ts')
    conversations = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].conversations
    editing = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].editing
    github = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].integrations.github
  })

  beforeEach(() => invoke.mockReset())

  test('validates context-menu events and removes its subscription', () => {
    const listener = jest.fn()
    const unsubscribe = editing.onContextMenu(listener)
    const receive = on.mock.calls.at(-1)![1]
    receive({}, { items: 'invalid' })
    expect(listener).not.toHaveBeenCalled()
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

  test('validates context-menu action indexes before IPC', async () => {
    const request = { action: 'menu' as const, menuId: crypto.randomUUID(), index: 0 }
    await editing.execute(request)
    expect(invoke).toHaveBeenCalledWith('editing:execute', request)
    invoke.mockClear()
    await expect(editing.execute({ ...request, index: -1 })).rejects.toThrow()
    expect(invoke).not.toHaveBeenCalled()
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

  test('GitHub rejects unknown controls with recovery instructions instead of a schema dump', async () => {
    await expect(
      github.request({ action: 'unknownControl' } as unknown as GitHubRequest)
    ).resolves.toEqual({
      ok: false,
      error: expect.stringContaining('Fully restart Cubit')
    })
    expect(invoke).not.toHaveBeenCalled()
  })

  test('forwards a valid planning request with both model targets to the main process', async () => {
    const request = {
      action: 'startPlanning',
      workItemId: crypto.randomUUID(),
      estimateTarget: { providerId: 'ollama', modelId: 'estimator', effort: null },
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

  test('returns a short failure for invalid requests without throwing a Zod union dump', async () => {
    const request = {
      action: 'startPlanning',
      workItemId: 'invalid',
      estimateTarget: { providerId: 'codex', modelId: 'estimator', effort: null },
      planningTarget: { providerId: 'codex', modelId: 'planner', effort: null }
    } as const

    const reply = await conversations.request(request)
    expect(reply.ok).toBe(false)
    if (reply.ok) throw new Error('Invalid request was accepted.')
    expect(reply.error).toContain('Fully restart Cubit')
    expect(reply.error.length).toBeLessThan(150)
    expect(reply.error).not.toContain('invalid_union')
    expect(invoke).not.toHaveBeenCalled()
  })

  test('returns a structured failure for excessive attachments without invoking the main process', async () => {
    const reply = await conversations.request({
      action: 'send',
      projectId: crypto.randomUUID(),
      prompt: 'Inspect files',
      attachments: Array.from({ length: 9 }, (_, index) => ({
        name: `note-${index}.txt`,
        mimeType: 'text/plain',
        data: 'YQ=='
      }))
    })
    expect(reply).toMatchObject({
      ok: false,
      error: expect.stringContaining('Invalid Conversation request.')
    })
    expect(invoke).not.toHaveBeenCalled()
  })

  test('preserves the main-process failure for valid requests', async () => {
    invoke.mockResolvedValue({ ok: false, error: 'Choose an available Model Target.' })
    await expect(
      conversations.request({ action: 'read', conversationId: crypto.randomUUID() })
    ).resolves.toEqual({ ok: false, error: 'Choose an available Model Target.' })
  })
})
