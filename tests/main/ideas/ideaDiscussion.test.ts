import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discussionIsUnchanged } from '../../../src/main/ideas/ideaDiscussion.ts'
import type { PersistedAppState } from '../../../src/main/persistence/schemas.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import type { Idea } from '../../../src/shared/ideas/ideas.ts'

test('a discussion is unchanged while the versions of the Idea and its Conversations stay', (t) => {
  const idea = { id: 'idea', updatedAt: '1', conversationIds: ['a', 'b'] } as Idea
  const records = [
    { id: 'a', updatedAt: '1' },
    { id: 'b', updatedAt: '1' }
  ] as ConversationRecord[]
  const unchanged = (ideas: Idea[], conversations: ConversationRecord[]): boolean =>
    discussionIsUnchanged({ ideas, conversations } as PersistedAppState, idea, records)
  const other = { id: 'other', updatedAt: '2' } as ConversationRecord
  const stringify = t.mock.method(JSON, 'stringify')
  assert.equal(unchanged([{ ...idea }], [other, ...structuredClone(records)]), true)
  assert.equal(unchanged([{ ...idea, updatedAt: '2' }], records), false)
  assert.equal(unchanged([], records), false)
  assert.equal(unchanged([idea], [records[0], { ...records[1], updatedAt: '2' }]), false)
  assert.equal(unchanged([idea], [records[0]]), false)
  assert.equal(stringify.mock.callCount(), 0)
})
