import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../../../src/shared/conversations.ts'
import {
  citationThreadSchema,
  missingSearchCitations,
  recoverSearchCitations
} from '../../../src/main/conversations/recoverSearchCitations.ts'

test('recovery matches source results to the correct saved turn', () => {
  const marker = '\uE200cite\uE202turn0search0\uE201'
  const first = { id: 'one', assistantText: `First ${marker}`, citations: undefined }
  const second = { id: 'two', assistantText: `Second ${marker}`, citations: undefined }
  const conversation = { turns: [first, second] } as unknown as Conversation
  const thread = citationThreadSchema.parse({
    thread: {
      turns: [
        {
          items: [
            { type: 'agentMessage', text: first.assistantText },
            {
              type: 'webSearch',
              results: [
                { ref_id: 'turn0search0', title: 'First', url: 'https://example.com/first' }
              ]
            }
          ]
        },
        {
          items: [
            { type: 'agentMessage', text: second.assistantText },
            {
              type: 'webSearch',
              results: [
                { ref_id: 'turn0search0', title: 'Second', url: 'https://example.com/second' }
              ]
            }
          ]
        }
      ]
    }
  })
  assert.deepEqual(
    recoverSearchCitations(conversation, thread).map(({ turnId, results }) => [
      turnId,
      (results[0] as { title: string }).title
    ]),
    [
      ['one', 'First'],
      ['two', 'Second']
    ]
  )
  assert.equal(
    missingSearchCitations({
      ...first,
      citations: [{ refId: 'turn0search0', title: 'First', url: 'https://example.com/first' }]
    } as Conversation['turns'][number]),
    false
  )
})

test('recovery does not guess when retained replies are ambiguous', () => {
  const text = 'Repeated \uE200cite\uE202turn0search0\uE201'
  const conversation = { turns: [{ id: 'one', assistantText: text }] } as unknown as Conversation
  const item = {
    items: [
      { type: 'agentMessage', text },
      {
        type: 'webSearch',
        results: [{ ref_id: 'turn0search0', title: 'Source', url: 'https://example.com' }]
      }
    ]
  }
  assert.deepEqual(
    recoverSearchCitations(
      conversation,
      citationThreadSchema.parse({ thread: { turns: [item, item] } })
    ),
    []
  )
})
