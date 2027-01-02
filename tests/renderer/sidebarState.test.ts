import assert from 'node:assert/strict'
import test from 'node:test'
import type { AttentionEntry } from '../../src/shared/attention.ts'
import { summarizeConversation, type Conversation } from '../../src/shared/conversations.ts'
import {
  avatarTextColor,
  countConversationStates,
  filterConversations,
  getConversationState,
  hasProjectConversationCounts,
  latestMessage,
  markFailed,
  matchesConversationFilter,
  sortConversations,
  type SidebarConversation
} from '../../src/renderer/src/components/sidebar/sidebarState.ts'

function summary(overrides: Partial<SidebarConversation> = {}): SidebarConversation {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    projectId: '00000000-0000-4000-8000-000000000010',
    title: 'Conversation',
    titleIsCustom: false,
    status: 'completed',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    target: null,
    workItemId: null,
    purpose: 'general',
    latestMessageId: '00000000-0000-4000-8000-000000000101',
    pendingPermission: false,
    failed: overrides.status === 'failed',
    ...overrides
  }
}

test('project avatar initials contrast with dark and light fills', () => {
  assert.equal(avatarTextColor('#15803d'), 'var(--color-on-accent)')
  assert.equal(
    avatarTextColor('#f0e442'),
    'light-dark(var(--color-foreground), var(--color-background))'
  )
  assert.equal(
    avatarTextColor('#fff'),
    'light-dark(var(--color-foreground), var(--color-background))'
  )
})

test('conversation state tracks permission, failure, working and unread separately', () => {
  const conversation = {
    id: 'conversation',
    title: 'Plan',
    status: 'completed',
    turns: [
      {
        messages: [{ id: 'message', content: 'Build the sidebar' }],
        activities: [{ type: 'command', status: 'completed', detail: 'secret output' }]
      }
    ]
  } as Conversation
  assert.equal(latestMessage(summarizeConversation(conversation)), 'message')
  assert.deepEqual(getConversationState(summarizeConversation(conversation)), {
    waitingForPermission: false,
    failed: false,
    working: false,
    unread: true
  })
  assert.deepEqual(getConversationState(summarizeConversation(conversation), 'message'), {
    waitingForPermission: false,
    failed: false,
    working: false,
    unread: false
  })

  const entry = { kind: 'failedRun', source: { conversationId: conversation.id } }
  const state = (kind = entry.kind): ReturnType<typeof getConversationState> =>
    getConversationState(
      markFailed([summarizeConversation(conversation)], [{ ...entry, kind } as AttentionEntry])[0]
    )
  assert.equal(state('permission').failed, false)
  assert.deepEqual(state(), {
    waitingForPermission: false,
    failed: true,
    working: false,
    unread: true
  })

  conversation.status = 'active'
  // The retry is running, which the Inbox entry says as well.
  assert.deepEqual(state(), {
    waitingForPermission: false,
    failed: false,
    working: true,
    unread: true
  })
  conversation.turns[0].activities.push({
    type: 'permission',
    status: 'pending'
  } as Conversation['turns'][number]['activities'][number])
  assert.deepEqual(getConversationState(summarizeConversation(conversation)), {
    waitingForPermission: true,
    failed: false,
    working: true,
    unread: true
  })
  assert.deepEqual(getConversationState(summarizeConversation(conversation), 'message'), {
    waitingForPermission: true,
    failed: false,
    working: true,
    unread: false
  })
})

test('project counts aggregate permission, failure and unread independently', () => {
  const permission = summary({
    id: '00000000-0000-4000-8000-000000000001',
    status: 'active',
    pendingPermission: true,
    latestMessageId: 'msg-1'
  })
  const failedAndUnread = summary({
    id: '00000000-0000-4000-8000-000000000002',
    status: 'failed',
    latestMessageId: 'msg-2'
  })
  const unreadOnly = summary({
    id: '00000000-0000-4000-8000-000000000003',
    status: 'completed',
    latestMessageId: 'msg-3'
  })
  const readOnly = summary({
    id: '00000000-0000-4000-8000-000000000004',
    status: 'completed',
    latestMessageId: 'msg-4'
  })

  const counts = countConversationStates([permission, failedAndUnread, unreadOnly, readOnly], {
    [permission.id]: 'msg-1',
    [readOnly.id]: 'msg-4'
  })
  assert.deepEqual(counts, { waitingForPermission: 1, failed: 1, unread: 2 })
  assert.equal(hasProjectConversationCounts(counts), true)

  const none = countConversationStates([readOnly], { [readOnly.id]: 'msg-4' })
  assert.deepEqual(none, { waitingForPermission: 0, failed: 0, unread: 0 })
  assert.equal(hasProjectConversationCounts(none), false)
})

test('filtering matches multi-state conversations and preserves newest-first order across windows', () => {
  const olderPermission = summary({
    id: '00000000-0000-4000-8000-000000000001',
    status: 'active',
    pendingPermission: true,
    updatedAt: '2026-01-01T10:00:00.000Z',
    latestMessageId: 'msg-1'
  })
  const tiedA = summary({
    id: '00000000-0000-4000-8000-000000000002',
    status: 'failed',
    updatedAt: '2026-01-01T11:00:00.000Z',
    latestMessageId: 'msg-2'
  })
  const tiedB = summary({
    id: '00000000-0000-4000-8000-000000000003',
    status: 'completed',
    updatedAt: '2026-01-01T11:00:00.000Z',
    latestMessageId: 'msg-3'
  })
  const seen = { [olderPermission.id]: 'msg-1' }

  const forward = sortConversations([olderPermission, tiedA, tiedB]).map(({ id }) => id)
  const reversed = sortConversations([tiedB, tiedA, olderPermission]).map(({ id }) => id)
  assert.deepEqual(forward, reversed)
  assert.deepEqual(forward, [tiedB.id, tiedA.id, olderPermission.id])

  assert.equal(matchesConversationFilter(tiedA, 'failed', seen[tiedA.id]), true)
  assert.equal(matchesConversationFilter(tiedA, 'unread', seen[tiedA.id]), true)
  assert.equal(matchesConversationFilter(tiedA, 'waitingForPermission', seen[tiedA.id]), false)

  assert.deepEqual(
    filterConversations([olderPermission, tiedA, tiedB], 'unread', seen).map(({ id }) => id),
    [tiedB.id, tiedA.id]
  )
  assert.deepEqual(
    filterConversations([olderPermission, tiedA, tiedB], 'failed', seen).map(({ id }) => id),
    [tiedA.id]
  )
  assert.deepEqual(
    filterConversations([olderPermission, tiedA, tiedB], 'waitingForPermission', seen).map(
      ({ id }) => id
    ),
    [olderPermission.id]
  )
  assert.deepEqual(filterConversations([tiedB], 'failed', seen), [])
})

test('archived conversations appear only under Archived', () => {
  const listed = summary({ status: 'failed' })
  const archived = summary({
    id: '00000000-0000-4000-8000-000000000002',
    status: 'failed',
    archivedAt: '2026-01-02T10:00:00.000Z'
  })
  const shown = (filter: Parameters<typeof filterConversations>[1]): string[] =>
    filterConversations([listed, archived], filter, {}).map(({ id }) => id)
  assert.deepEqual(shown(null), [listed.id])
  assert.deepEqual(shown('failed'), [listed.id])
  assert.deepEqual(shown('unread'), [listed.id])
  assert.deepEqual(shown('archived'), [archived.id])
  assert.equal(countConversationStates([listed, archived], {}).failed, 1)
})
