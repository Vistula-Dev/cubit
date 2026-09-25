import { strict as assert } from 'node:assert'
import test from 'node:test'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'
import {
  getCurrentExecutionProposal,
  getCurrentImplementationPlanCorrection,
  getCurrentImplementationPlanVersions,
  getCurrentWorkItemTimeline,
  getLatestImplementationPlanTarget
} from '../src/shared/workItemTimeline.ts'

test('edits content and changes lifecycle and ordering independently', () => {
  const item = WorkItem.create('project', 'Draft', 'Initial description', false, 0)
  const { id, projectId } = item

  item.edit('Ready', 'Updated description', true)
  item.recordTimelineEntry({
    type: 'execution_proposal_requested',
    description: 'Execution proposal requested.'
  })
  item.setOrdering(2)

  assert.equal(item.id, id)
  assert.equal(item.projectId, projectId)
  assert.equal(item.name, 'Ready')
  assert.equal(item.description, 'Updated description')
  assert.equal(item.assistanceMode, true)
  assert.equal(item.lifecycleState, 'execution_proposal')
  assert.equal(item.ordering, 2)
})

test('only changes assistance mode while in draft', () => {
  const item = WorkItem.create('project', 'Draft', '', true, 0)
  item.recordTimelineEntry({
    type: 'execution_proposal_requested',
    description: 'Execution proposal requested.'
  })

  item.edit('Planned', 'Updated description', false)

  assert.equal(item.name, 'Planned')
  assert.equal(item.description, 'Updated description')
  assert.equal(item.assistanceMode, true)
})

test('records an append-only timeline beginning with creation', () => {
  const item = WorkItem.create('project', 'Draft', '', true, 0)
  const created = item.timeline[0]

  assert.equal(created.type, 'work_item_created')
  assert.match(created.timestamp, /^\d{4}-\d{2}-\d{2}T/)

  const requested = item.recordTimelineEntry({
    type: 'execution_proposal_requested',
    description: 'Execution proposal requested.'
  })

  assert.deepEqual(item.timeline, [created, requested])
})

test('derives lifecycle from retained timeline history', () => {
  const item = WorkItem.create('project', 'Manual', '', false, 0)

  item.recordTimelineEntry({ type: 'moved_to_planning', description: 'Moved to Planning.' })
  assert.equal(item.lifecycleState, 'planning')
  item.recordTimelineEntry({
    type: 'moved_to_implementing',
    description: 'Moved to Implementing.'
  })
  assert.equal(item.lifecycleState, 'implementing')
  item.recordTimelineEntry({ type: 'moved_to_review', description: 'Moved to Review.' })
  assert.equal(item.lifecycleState, 'review')
  item.recordTimelineEntry({ type: 'moved_to_complete', description: 'Moved to Complete.' })
  assert.equal(item.lifecycleState, 'completed')
  item.recordTimelineEntry({ type: 'moved_to_draft', description: 'Moved to Draft.' })

  assert.equal(item.lifecycleState, 'draft')
  assert.deepEqual(
    item.timeline.map(({ type }) => type),
    [
      'work_item_created',
      'moved_to_planning',
      'moved_to_implementing',
      'moved_to_review',
      'moved_to_complete',
      'moved_to_draft'
    ]
  )
})

test('derives assisted failure and retry states from timeline history', () => {
  const item = WorkItem.create('project', 'Assisted', '', true, 0)

  item.recordTimelineEntry({
    type: 'execution_proposal_requested',
    description: 'Execution proposal requested.'
  })
  assert.equal(item.lifecycleState, 'execution_proposal')

  item.recordTimelineEntry({
    type: 'execution_proposal_failed',
    description: 'Execution proposal failed.',
    payload: { message: 'Provider unavailable.' }
  })
  assert.equal(item.lifecycleState, 'execution_proposal_failed')

  item.recordTimelineEntry({
    type: 'execution_proposal_requested',
    description: 'Execution proposal requested again.'
  })
  assert.equal(item.lifecycleState, 'execution_proposal')
})

test('derives Implementation Plan and Gate 1 lifecycle states', () => {
  const item = WorkItem.create('project', 'Assisted', '', true, 0)

  item.recordTimelineEntry({
    type: 'implementation_plan_requested',
    description: 'Implementation Plan requested.'
  })
  assert.equal(item.lifecycleState, 'preparing_implementation_plan')
  item.recordTimelineEntry({
    type: 'implementation_plan_failed',
    description: 'Implementation Plan failed.',
    payload: { message: 'Provider unavailable.' }
  })
  assert.equal(item.lifecycleState, 'implementation_plan_failed')
  item.recordTimelineEntry({
    type: 'implementation_plan_requested',
    description: 'Implementation Plan requested again.'
  })
  item.recordTimelineEntry({
    type: 'implementation_plan_ready',
    description: 'Implementation Plan is ready.',
    payload: '# Scope\n\nImplement the requested feature.'
  })
  assert.equal(item.lifecycleState, 'implementation_plan_ready')
  item.recordTimelineEntry({
    type: 'implementation_plan_rejected',
    description: 'Implementation Plan rejected.',
    payload: { comment: 'Add a migration step.' }
  })
  assert.equal(item.lifecycleState, 'preparing_implementation_plan')
  item.recordTimelineEntry({
    type: 'implementation_plan_accepted',
    description: 'Implementation Plan accepted.'
  })
  assert.equal(item.lifecycleState, 'implementation_pending')
})

test('derives Implementation Run lifecycle states', () => {
  const item = WorkItem.create('project', 'Name', '', true, 0)
  item.recordTimelineEntry({
    type: 'implementation_started',
    description: 'Implementation Run started.',
    payload: {
      target: { providerId: 'codex', modelId: 'gpt-5', effort: 'high' },
      executionLimits: { wallClockMinutes: 90 }
    }
  })
  assert.equal(item.lifecycleState, 'implementing')
  item.recordTimelineEntry({
    type: 'implementation_paused',
    description: 'Implementation Run paused.'
  })
  assert.equal(item.lifecycleState, 'implementation_paused')
  item.recordTimelineEntry({
    type: 'implementation_resumed',
    description: 'Implementation Run resumed.'
  })
  assert.equal(item.lifecycleState, 'implementing')
  item.recordTimelineEntry({
    type: 'implementation_finished',
    description: 'Implementation Run finished.',
    payload: { output: 'Done.' }
  })
  assert.equal(item.lifecycleState, 'implementation_complete')
  item.recordTimelineEntry({ type: 'checks_started', description: 'Checks started.' })
  assert.equal(item.lifecycleState, 'checking')
  item.recordTimelineEntry({
    type: 'checks_complete',
    description: 'Checks complete.',
    payload: { successful: 0, failed: 1, cancelled: 0 }
  })
  assert.equal(item.lifecycleState, 'checks_failed')
})

test('keeps pre-reset events only as historical records', () => {
  const item = WorkItem.create('project', 'Assisted', '', true, 0)
  item.recordTimelineEntry({
    type: 'implementation_plan_requested',
    description: 'Implementation Plan requested.',
    payload: { target: { providerId: 'codex', modelId: 'gpt-5', effort: 'high' } }
  })
  item.recordTimelineEntry({
    type: 'implementation_plan_ready',
    description: 'Implementation Plan is ready.',
    payload: '# Scope\n\nOld evidence.'
  })
  item.recordTimelineEntry({ type: 'moved_to_draft', description: 'Reset to Draft.' })

  assert.equal(item.timeline.length, 4)
  assert.deepEqual(
    getCurrentWorkItemTimeline(item.timeline).map(({ type }) => type),
    ['moved_to_draft']
  )
  assert.equal(item.lifecycleState, 'draft')
  assert.equal(getCurrentExecutionProposal(item.timeline), null)
  assert.equal(getCurrentImplementationPlanCorrection(item.timeline), null)
  assert.equal(getLatestImplementationPlanTarget(item.timeline), null)
  assert.deepEqual(getCurrentImplementationPlanVersions(item.timeline), [])
})

test('selects only the current rejected Plan as correction evidence', () => {
  const item = WorkItem.create('project', 'Assisted', '', true, 0)
  item.recordTimelineEntry({
    type: 'implementation_plan_ready',
    description: 'Implementation Plan is ready.',
    payload: '# Scope\n\nCurrent plan.'
  })
  item.recordTimelineEntry({
    type: 'implementation_plan_rejected',
    description: 'Implementation Plan rejected.',
    payload: { comment: 'Add validation.' }
  })

  assert.deepEqual(getCurrentImplementationPlanCorrection(item.timeline), {
    previousPlan: '# Scope\n\nCurrent plan.',
    rejectionComment: 'Add validation.'
  })
  assert.deepEqual(
    getCurrentImplementationPlanVersions(item.timeline).map(({ payload }) => payload),
    ['# Scope\n\nCurrent plan.']
  )
})
