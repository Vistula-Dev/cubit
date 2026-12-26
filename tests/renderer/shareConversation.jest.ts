import type { Conversation } from '../../src/shared/conversations'
import { shareConversation } from '../../src/renderer/src/utils/shareConversation'

function conversation(text: string, citation = 'source'): Conversation {
  return {
    id: 'one',
    turns: [{ id: 'turn', assistantText: text, citations: [{ title: citation }] }]
  } as unknown as Conversation
}

test('shares unchanged turns and citations without hiding changed data', () => {
  const previous = conversation('answer')
  const same = shareConversation(previous, conversation('answer'))!
  expect(same.turns[0]).toBe(previous.turns[0])
  const updated = shareConversation(previous, conversation('new answer'))!
  expect(updated.turns[0]).not.toBe(previous.turns[0])
  expect(updated.turns[0].citations).toBe(previous.turns[0].citations)
  const changedCitation = shareConversation(previous, conversation('answer', 'other'))!
  expect(changedCitation.turns[0].citations).not.toBe(previous.turns[0].citations)
})
