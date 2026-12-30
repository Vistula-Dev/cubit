let mockDraft: unknown = null
const mockSetDraft = jest.fn((value: unknown) => {
  mockDraft = typeof value === 'function' ? value(mockDraft) : value
})

jest.mock('react', () => ({
  useCallback: <T>(fn: T): T => fn
}))

jest.mock('../../src/renderer/src/components/workbench/tabContext', () => ({
  useTabValue: () => [mockDraft, mockSetDraft]
}))

import type { Conversation, ConversationTurn } from '../../src/shared/conversations'
import {
  planningReadOnlyTooltip,
  useConversationPermission
} from '../../src/renderer/src/components/conversations/composer/useConversationPermission'

const now = '2026-01-01T00:00:00.000Z'
const id = '00000000-0000-4000-8000-000000000001'
const workItemId = '00000000-0000-4000-8000-000000000002'

function makeTurn(overrides: Partial<ConversationTurn> = {}): ConversationTurn {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    messages: [],
    activities: [],
    promptOrigin: 'user',
    attachmentNames: [],
    attachmentMimeTypes: [],
    status: 'completed',
    error: null,
    createdAt: now,
    updatedAt: now,
    runId: null,
    prompt: 'Hello',
    assistantText: 'Hi',
    ...overrides
  }
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id,
    projectId: '00000000-0000-4000-8000-000000000004',
    title: 'Test',
    titleIsCustom: false,
    turns: [],
    selectedTurnId: null,
    status: 'idle',
    error: null,
    createdAt: now,
    updatedAt: now,
    provider: { threadId: null, turnId: null },
    target: null,
    workItemId: null,
    purpose: 'general',
    ...overrides
  }
}

beforeEach(() => {
  mockDraft = null
  mockSetDraft.mockClear()
})

test('a new Project Conversation starts at restricted and keeps its choice in tab state', () => {
  const onSelect = jest.fn(async () => {})
  const initial = useConversationPermission({
    advisory: false,
    stage: 'planning',
    conversation: null,
    conversationId: null,
    turns: [],
    onSelect
  })
  expect(initial).toMatchObject({
    permission: 'restricted',
    displayedPermission: 'restricted',
    readOnly: false,
    readOnlyTooltip: undefined,
    allowRestricted: true
  })

  initial.select('alwaysAsk')
  expect(mockSetDraft).toHaveBeenCalledWith('alwaysAsk')
  expect(onSelect).not.toHaveBeenCalled()

  const updated = useConversationPermission({
    advisory: false,
    stage: 'planning',
    conversation: null,
    conversationId: null,
    turns: [],
    onSelect
  })
  expect(updated.permission).toBe('alwaysAsk')
  expect(updated.displayedPermission).toBe('alwaysAsk')
})

test('a Planning Conversation is always read-only with the planning tooltip', () => {
  const onSelect = jest.fn(async () => {})
  mockDraft = 'allowAll'
  const conversation = makeConversation({ workItemId, purpose: 'planning', permission: 'allowAll' })
  const access = useConversationPermission({
    advisory: false,
    stage: 'planning',
    conversation,
    conversationId: conversation.id,
    turns: [],
    onSelect
  })
  expect(access).toMatchObject({
    permission: 'restricted',
    displayedPermission: 'restricted',
    readOnly: true,
    readOnlyTooltip: planningReadOnlyTooltip,
    allowRestricted: false
  })
  access.select('allowAll')
  expect(onSelect).not.toHaveBeenCalled()
  expect(mockSetDraft).not.toHaveBeenCalled()
})

test('an Idea discussion is read-only without the planning tooltip', () => {
  const onSelect = jest.fn(async () => {})
  const access = useConversationPermission({
    advisory: true,
    stage: 'planning',
    conversation: null,
    conversationId: null,
    turns: [],
    onSelect
  })
  expect(access).toMatchObject({
    permission: 'restricted',
    displayedPermission: 'restricted',
    readOnly: true,
    readOnlyTooltip: undefined,
    allowRestricted: false
  })
})

test('an existing Implementation Conversation shares main permission, refuses restricted, and displays the active Turn level', () => {
  const onSelect = jest.fn(async () => {})
  mockDraft = 'restricted'
  const activeTurn = makeTurn({ status: 'active', permission: 'alwaysAsk' })
  const conversation = makeConversation({
    workItemId,
    purpose: 'implementation',
    permission: 'allowAll',
    turns: [activeTurn]
  })
  const activeAccess = useConversationPermission({
    advisory: false,
    stage: 'implementing',
    conversation,
    conversationId: conversation.id,
    turns: [activeTurn],
    onSelect
  })
  expect(activeAccess.permission).toBe('allowAll')
  expect(activeAccess.displayedPermission).toBe('alwaysAsk')
  expect(activeAccess.allowRestricted).toBe(false)

  activeAccess.select('restricted')
  expect(onSelect).not.toHaveBeenCalled()
  activeAccess.select('allowSafe')
  expect(onSelect).toHaveBeenCalledWith('allowSafe')
  expect(mockSetDraft).not.toHaveBeenCalled()

  const finishedTurn = makeTurn({ status: 'completed', permission: 'alwaysAsk' })
  const idleAccess = useConversationPermission({
    advisory: false,
    stage: 'implementing',
    conversation: { ...conversation, turns: [finishedTurn] },
    conversationId: conversation.id,
    turns: [finishedTurn],
    onSelect
  })
  expect(idleAccess.displayedPermission).toBe('allowAll')
})
