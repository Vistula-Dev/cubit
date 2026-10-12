import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../src/shared/conversations.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'
import { getBoardAttentionItems } from '../src/renderer/src/components/boardAttention.ts'

test('board attention includes decisions and failures without flagging ordinary work', () => {
  const draft = new WorkItem('project', 'Draft', '', false, 0)
  const review = new WorkItem('project', 'Review', '', false, 1)
  review.recordTimelineEntry({ type: 'moved_to_review', description: 'Ready for review' })
  const failed = new WorkItem('project', 'Failed', '', true, 2)
  failed.recordTimelineEntry({
    type: 'execution_proposal_failed',
    description: 'Failed',
    payload: { message: 'Failed' }
  })
  const items = getBoardAttentionItems([draft, review, failed], [])
  assert.deepEqual(
    items.map(({ workItem }) => workItem.name),
    ['Review', 'Failed']
  )
  assert.equal(items[0].reason, 'Ready for review')
})

test('a permission request flags its linked Work Item only', () => {
  const waiting = new WorkItem('project', 'Waiting', '', true, 0)
  const other = new WorkItem('project', 'Other', '', true, 1)
  const conversation = {
    workItemId: waiting.id,
    status: 'active',
    turns: [{ activities: [{ type: 'permission', status: 'pending' }] }]
  } as Conversation
  assert.deepEqual(getBoardAttentionItems([waiting, other], [conversation]), [
    { workItem: waiting, reason: 'Conversation needs attention' }
  ])
})
