import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../../src/shared/conversations.ts'
import {
  avatarTextColor,
  getConversationState,
  latestMessage,
  matchesConversation,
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
    status: 'active',
    turns: [
      {
        messages: [{ id: 'message', content: 'Build the sidebar' }],
        activities: [{ type: 'command', status: 'completed', detail: 'secret output' }]
      }
    ]
  } as Conversation
  assert.equal(matchesConversation(conversation, 'sidebar'), true)
  assert.equal(matchesConversation(conversation, 'secret output'), false)
  assert.equal(latestMessage(conversation), 'message')
  assert.equal(needsAttention(conversation), false)
  assert.equal(getConversationState(conversation), 'unread')
  assert.equal(getConversationState(conversation, 'message'), null)
  conversation.turns[0].status = 'active'
  assert.equal(getConversationState(conversation), 'working')
  conversation.turns[0].activities.push({
    type: 'permission',
    status: 'pending'
  } as Conversation['turns'][number]['activities'][number])
  assert.equal(needsAttention(conversation), true)
  assert.equal(getConversationState(conversation), 'attention')
})
