import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  conversationPurposeColor,
  workItemConversationPurpose
} from '../../src/renderer/src/models/conversationPurpose.ts'
import { getKanbanColumn } from '../../src/renderer/src/models/kanban.ts'

test('omits purpose markers for Conversations not bound to a Work Item', () => {
  assert.equal(workItemConversationPurpose({ workItemId: null, purpose: 'general' }), null)
  assert.equal(workItemConversationPurpose({ workItemId: null, purpose: 'planning' }), null)
})

test('maps Work Item Conversations, including promoted general ones, to stage purposes', () => {
  assert.equal(workItemConversationPurpose({ workItemId: 'wi-1', purpose: 'general' }), 'planning')
  assert.equal(workItemConversationPurpose({ workItemId: 'wi-1', purpose: 'planning' }), 'planning')
  assert.equal(
    workItemConversationPurpose({ workItemId: 'wi-1', purpose: 'implementation' }),
    'implementation'
  )
  assert.equal(workItemConversationPurpose({ workItemId: 'wi-1', purpose: 'review' }), 'review')
})

test('uses Kanban column colors for Work Item Conversation purposes', () => {
  assert.equal(conversationPurposeColor('planning'), getKanbanColumn('planning').color)
  assert.equal(conversationPurposeColor('implementation'), getKanbanColumn('implementing').color)
  assert.equal(conversationPurposeColor('review'), getKanbanColumn('review').color)
})
