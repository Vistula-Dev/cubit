import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeConversation, type Conversation } from '../../src/shared/conversations.ts'
import {
  avatarTextColor,
  getConversationState,
  latestMessage,
  needsAttention
} from '../../src/renderer/src/components/sidebar/sidebarState.ts'

test('project avatar initials contrast with dark and light fills', () => {
  assert.equal(avatarTextColor('#15803d'), 'var(--color-foreground)')
  assert.equal(avatarTextColor('#f0e442'), 'var(--color-background)')
  assert.equal(avatarTextColor('#fff'), 'var(--color-background)')
})

test('sidebar searches messages but excludes intermediate activity', () => {
  const conversation = {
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
  assert.equal(needsAttention(summarizeConversation(conversation)), false)
  assert.equal(getConversationState(summarizeConversation(conversation)), 'unread')
  assert.equal(getConversationState(summarizeConversation(conversation), 'message'), null)
  conversation.status = 'active'
  assert.equal(getConversationState(summarizeConversation(conversation)), 'working')
  conversation.turns[0].activities.push({
    type: 'permission',
    status: 'pending'
  } as Conversation['turns'][number]['activities'][number])
  assert.equal(needsAttention(summarizeConversation(conversation)), true)
  assert.equal(getConversationState(summarizeConversation(conversation)), 'attention')
})
