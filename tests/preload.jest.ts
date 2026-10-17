import type { ConversationAPI } from '../src/shared/conversations.ts'

const invoke = jest.fn()
const exposeInMainWorld = jest.fn()

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke }
}))

describe('Conversation preload boundary', () => {
  let conversations: ConversationAPI
  const isolatedDescriptor = Object.getOwnPropertyDescriptor(process, 'contextIsolated')

  beforeAll(async () => {
    Object.defineProperty(process, 'contextIsolated', { configurable: true, value: true })
    await import('../src/preload/index.ts')
    conversations = exposeInMainWorld.mock.calls.find(([name]) => name === 'api')![1].conversations
  })

  afterAll(() => {
    if (isolatedDescriptor) Object.defineProperty(process, 'contextIsolated', isolatedDescriptor)
    else Reflect.deleteProperty(process, 'contextIsolated')
  })

  beforeEach(() => invoke.mockReset())

  test('forwards a valid planning request with both model targets to the main process', async () => {
    const request = {
      action: 'startPlanning',
      workItemId: crypto.randomUUID(),
      estimateTarget: { providerId: 'ollama', modelId: 'estimator', effort: null },
      planningTarget: { providerId: 'codex', modelId: 'planner', effort: 'high' }
    } as const
    invoke.mockResolvedValue({ ok: true, conversation: null })

    await expect(conversations.request(request)).resolves.toEqual({ ok: true, conversation: null })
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
