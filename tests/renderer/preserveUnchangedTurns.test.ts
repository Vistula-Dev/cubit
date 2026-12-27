import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../../src/shared/conversations.ts'
import { preserveUnchangedTurns } from '../../src/renderer/src/utils/preserveUnchangedTurns.ts'

function conversation(text: string, citation = 'source'): Conversation {
  return {
    id: 'one',
    turns: [{ id: 'turn', assistantText: text, citations: [{ title: citation }] }]
  } as unknown as Conversation
}

test('preserves unchanged turns and citations without hiding changed data', () => {
  const previous = conversation('answer')
  const same = preserveUnchangedTurns(previous, conversation('answer'))!
  assert.equal(same.turns[0], previous.turns[0])
  const updated = preserveUnchangedTurns(previous, conversation('new answer'))!
  assert.notEqual(updated.turns[0], previous.turns[0])
  assert.equal(updated.turns[0].citations, previous.turns[0].citations)
  const changedCitation = preserveUnchangedTurns(previous, conversation('answer', 'other'))!
  assert.notEqual(changedCitation.turns[0].citations, previous.turns[0].citations)
})
