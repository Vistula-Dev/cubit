import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { AttentionEntry } from '../../src/shared/attention.ts'
import {
  formatWaitingTime,
  inboxBellLabel,
  inboxEntryPlace,
  inboxEntryState,
  inboxEntrySubject,
  inboxEntryTarget,
  inboxPopoverSlice
} from '../../src/renderer/src/components/inbox/inboxEntry.ts'

function makeEntry(overrides: Partial<AttentionEntry> = {}): AttentionEntry {
  return {
    id: `permission:${randomUUID()}`,
    kind: 'permission',
    group: 'needsAttention',
    title: 'Implement auth flow',
    reason: 'Run pnpm test',
    note: null,
    actionLabel: 'Open Conversation',
    projectId: randomUUID(),
    since: '2026-12-29T06:00:00.000Z',
    source: {},
    ...overrides
  }
}

test('formatWaitingTime formats relative wait durations across units and handles invalid dates', () => {
  const now = Date.parse('2026-12-29T08:00:00.000Z')
  assert.equal(formatWaitingTime('not-a-date', now), 'just now')
  assert.equal(formatWaitingTime('2026-12-29T08:05:00.000Z', now), 'just now')
  assert.equal(formatWaitingTime('2026-12-29T07:59:10.000Z', now), 'just now')
  assert.equal(formatWaitingTime('2026-12-29T07:59:00.000Z', now), '1m')
  assert.equal(formatWaitingTime('2026-12-29T07:12:00.000Z', now), '48m')
  assert.equal(formatWaitingTime('2026-12-29T07:00:00.000Z', now), '1h')
  assert.equal(formatWaitingTime('2026-12-28T09:00:00.000Z', now), '23h')
  assert.equal(formatWaitingTime('2026-12-28T08:00:00.000Z', now), '1d')
  assert.equal(formatWaitingTime('2026-12-25T07:00:00.000Z', now), '4d')
})

test('inboxBellLabel omits zero and announces open counts', () => {
  assert.equal(inboxBellLabel(0), 'Inbox')
  assert.equal(inboxBellLabel(1), 'Inbox, 1 open')
  assert.equal(inboxBellLabel(3), 'Inbox, 3 open')
})

test('inboxPopoverSlice caps visible entries at five and reports overflow', () => {
  const entries = Array.from({ length: 7 }, (_, index) =>
    makeEntry({ id: `permission:${index}`, title: `Entry ${index}` })
  )
  assert.deepEqual(inboxPopoverSlice(entries.slice(0, 3)), {
    visible: entries.slice(0, 3),
    overflow: 0
  })
  assert.deepEqual(inboxPopoverSlice(entries.slice(0, 5)), {
    visible: entries.slice(0, 5),
    overflow: 0
  })
  assert.deepEqual(inboxPopoverSlice(entries), {
    visible: entries.slice(0, 5),
    overflow: 2
  })
})

test('inboxEntrySubject prefers Work Item or Idea name over conversation title', () => {
  const workItemId = randomUUID()
  const ideaId = randomUUID()
  const names = {
    workItems: new Map([[workItemId, 'Fix login redirect']]),
    ideas: new Map([[ideaId, 'Offline mode']])
  }
  assert.equal(
    inboxEntrySubject(makeEntry({ source: { workItemId } }), names),
    'Fix login redirect'
  )
  assert.equal(inboxEntrySubject(makeEntry({ source: { ideaId } }), names), 'Offline mode')
  assert.equal(
    inboxEntrySubject(makeEntry({ title: 'Fallback title', source: {} }), names),
    'Fallback title'
  )
  assert.equal(
    inboxEntrySubject(
      makeEntry({ title: 'Unknown item', source: { workItemId: randomUUID() } }),
      names
    ),
    'Unknown item'
  )
})

test('inboxEntryPlace maps permission, activity and check sources to exact places', () => {
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const activityId = randomUUID()
  const workItemId = randomUUID()
  const checkId = randomUUID()

  assert.deepEqual(
    inboxEntryPlace(
      makeEntry({ kind: 'permission', source: { conversationId, turnId, activityId } })
    ),
    { kind: 'request', conversationId, turnId, activityId }
  )
  assert.deepEqual(
    inboxEntryPlace(
      makeEntry({ kind: 'toolError', source: { conversationId, turnId, activityId } })
    ),
    { kind: 'activity', conversationId, turnId, activityId }
  )
  assert.deepEqual(
    inboxEntryPlace(makeEntry({ kind: 'failedCheck', source: { workItemId, checkId } })),
    { kind: 'check', workItemId, checkId }
  )
  const failedRun = { kind: 'failedRun', source: { workItemId, conversationId } }
  assert.deepEqual(inboxEntryPlace(makeEntry(failedRun)), { kind: 'retry', conversationId })
  assert.equal(inboxEntryPlace(makeEntry({ ...failedRun, note: 'Retry is running' })), null)
  const messageId = randomUUID()
  assert.deepEqual(
    inboxEntryPlace(
      makeEntry({ kind: 'failedTurn', source: { conversationId, turnId, messageId } })
    ),
    { kind: 'message', conversationId, turnId, messageId }
  )
  assert.equal(inboxEntryPlace(makeEntry({ source: { conversationId } })), null)
  assert.equal(inboxEntryPlace(makeEntry({ source: { workItemId } })), null)
})

test('inboxEntryTarget opens owning Idea, Conversation, Work Item, Idea or Project', () => {
  const projectId = randomUUID()
  const conversationId = randomUUID()
  const ideaConversationId = randomUUID()
  const workItemId = randomUUID()
  const ideaId = randomUUID()
  const ideasByConversation = new Map([[ideaConversationId, ideaId]])

  assert.deepEqual(
    inboxEntryTarget(
      makeEntry({ projectId, source: { conversationId: ideaConversationId } }),
      ideasByConversation
    ),
    { kind: 'idea', entityId: ideaId }
  )
  assert.deepEqual(
    inboxEntryTarget(makeEntry({ projectId, source: { conversationId } }), ideasByConversation),
    { kind: 'conversation', entityId: conversationId, projectId }
  )
  assert.deepEqual(
    inboxEntryTarget(makeEntry({ projectId, source: { workItemId } }), ideasByConversation),
    { kind: 'workItem', entityId: workItemId }
  )
  assert.deepEqual(
    inboxEntryTarget(makeEntry({ projectId: null, source: { ideaId } }), ideasByConversation),
    { kind: 'idea', entityId: ideaId }
  )
  assert.deepEqual(inboxEntryTarget(makeEntry({ projectId, source: {} }), ideasByConversation), {
    kind: 'project',
    entityId: projectId
  })
  assert.equal(
    inboxEntryTarget(makeEntry({ projectId: null, source: {} }), ideasByConversation),
    null
  )
})

test('inboxEntryState shares the Conversation list symbols and leaves waiting entries to the clock', () => {
  const source = { conversationId: randomUUID() }
  assert.equal(inboxEntryState(makeEntry({ source })), 'waitingForPermission')
  assert.equal(inboxEntryState(makeEntry({ kind: 'failedImplementation', source })), 'failed')
  assert.equal(inboxEntryState(makeEntry({ kind: 'reply', source })), 'unread')
  assert.equal(inboxEntryState(makeEntry({ kind: 'reply' })), null)
  assert.equal(
    inboxEntryState(makeEntry({ kind: 'plan', group: 'awaitingDecision', source })),
    null
  )
})
