import assert from 'node:assert/strict'
import test from 'node:test'
import { ownedConversations } from '../../src/renderer/src/components/conversations/ownedConversations.ts'
import type { ConversationSummary } from '../../src/shared/conversations.ts'

test('Conversations of deleted Projects and Work Items are dropped, and unowned ones stay', () => {
  const conversation = (
    id: string,
    projectId: string | null,
    workItemId: string | null
  ): ConversationSummary => ({ id, projectId, workItemId }) as ConversationSummary
  const kept = ownedConversations(
    [
      conversation('general', null, null),
      conversation('project', 'p1', null),
      conversation('item', 'p1', 'w1'),
      conversation('deleted item', 'p1', 'w2'),
      conversation('deleted project', 'p2', null)
    ],
    [{ id: 'p1' }],
    [{ id: 'w1' }]
  )
  assert.deepEqual(
    kept.map(({ id }) => id),
    ['general', 'project', 'item']
  )
})
