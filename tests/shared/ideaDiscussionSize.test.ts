import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  ideaDiscussionBytes,
  ideaDiscussionMaxBytes,
  ideaDiscussionWarningBytes
} from '../../src/shared/ideas/ideaDiscussionSize.ts'
import type { ConversationRecord } from '../../src/shared/conversations.ts'

test('counts UTF-8 bytes across completed turns only', () => {
  const conversations = [
    {
      turns: [
        { status: 'completed', messages: [{ content: 'aé' }, { content: '🚑' }] },
        { status: 'failed', messages: [{ content: 'ignored' }] },
        { status: 'active', messages: [{ content: 'ignored' }] }
      ]
    },
    { turns: [{ status: 'completed', messages: [{ content: 'b' }] }] }
  ] as unknown as ConversationRecord[]
  assert.equal(ideaDiscussionBytes(conversations), 8)
  assert.equal(ideaDiscussionWarningBytes, 80_000)
  assert.equal(ideaDiscussionMaxBytes, 100_000)
})
