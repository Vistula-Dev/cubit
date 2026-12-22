import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  getCurrentWorkItemTimeline,
  type WorkItemTimelineEntryInput
} from '../../src/shared/workItems/workItemTimeline.ts'
import { newRun } from '../../src/main/workItems/WorkItemRuns.ts'
import { getWorkItemLifecycle } from '../../src/shared/workItems/workItemLifecycle.ts'
import { workItem } from '../support/workItem.ts'

/** The lifecycle state after creation and after each following entry. */
function lifecycleAfterEach(...entries: WorkItemTimelineEntryInput[]): string[] {
  return entries.map(
    (_entry, index) =>
      workItem({ assistanceMode: true }, ...entries.slice(0, index + 1)).lifecycleState
  )
}

test('derives lifecycle from retained timeline history', () => {
  assert.equal(workItem().lifecycleState, 'draft')
  assert.deepEqual(
    lifecycleAfterEach(
      { type: 'moved_to_planning', description: 'Moved to Planning.' },
      { type: 'moved_to_implementing', description: 'Moved to Implementing.' },
      { type: 'moved_to_review', description: 'Moved to Review.' },
      { type: 'moved_to_complete', description: 'Moved to Complete.' },
      { type: 'moved_to_draft', description: 'Moved to Draft.' }
    ),
    ['planning', 'implementing', 'review', 'completed', 'draft']
  )
})

test('keeps assisted failures and retries in planning from timeline history', () => {
  assert.deepEqual(
    lifecycleAfterEach(
      { type: 'execution_proposal_requested', description: 'Difficulty estimate requested.' },
      {
        type: 'execution_proposal_failed',
        description: 'Difficulty estimate failed.',
        payload: { message: 'Provider unavailable.' }
      },
      { type: 'execution_proposal_requested', description: 'Difficulty estimate requested again.' }
    ),
    ['planning', 'planning', 'planning']
  )
})

test('keeps plan preparation in planning until acceptance', () => {
  assert.deepEqual(
    lifecycleAfterEach(
      { type: 'implementation_plan_requested', description: 'Implementation Plan requested.' },
      {
        type: 'implementation_plan_failed',
        description: 'Implementation Plan failed.',
        payload: { message: 'Provider unavailable.' }
      },
      {
        type: 'implementation_plan_requested',
        description: 'Implementation Plan requested again.'
      },
      {
        type: 'implementation_plan_ready',
        description: 'Implementation Plan is ready.',
        payload: '# Scope\n\nImplement the requested feature.'
      },
      {
        type: 'implementation_plan_rejected',
        description: 'Implementation Plan rejected.',
        payload: { comment: 'Add a migration step.' }
      },
      { type: 'implementation_plan_accepted', description: 'Implementation Plan accepted.' }
    ),
    Array(6).fill('planning')
  )
})

test('derives Implementation Run lifecycle states', () => {
  assert.deepEqual(
    lifecycleAfterEach(
      {
        type: 'implementation_started',
        description: 'Implementation Run started.',
        payload: {
          target: { providerId: 'codex', modelId: 'gpt-5', effort: 'high' },
          executionLimits: { wallClockMinutes: 90 }
        }
      },
      { type: 'execution_proposal_requested', description: 'Planning continued.' },
      {
        type: 'implementation_error',
        description: 'Turn failed.',
        payload: { message: 'Retry available.', terminal: true }
      },
      {
        type: 'implementation_accepted',
        description: 'Implementation Run finished.',
        payload: { output: 'Done.', commit: 'a'.repeat(40), message: 'Implement change' }
      },
      { type: 'checks_started', description: 'Checks started.' },
      {
        type: 'checks_complete',
        description: 'Checks complete.',
        payload: { successful: 0, failed: 1, cancelled: 0 }
      }
    ),
    ['implementing', 'implementing', 'implementing', 'review', 'review', 'review']
  )
})

test('keeps pre-reset events only as historical records', () => {
  const item = workItem(
    { assistanceMode: true },
    {
      type: 'implementation_plan_requested',
      description: 'Implementation Plan requested.',
      payload: { target: { providerId: 'codex', modelId: 'gpt-5', effort: 'high' } }
    },
    {
      type: 'implementation_plan_ready',
      description: 'Implementation Plan is ready.',
      payload: '# Scope\n\nOld evidence.'
    },
    { type: 'moved_to_draft', description: 'Reset to Draft.' }
  )

  assert.equal(item.timeline.length, 4)
  assert.deepEqual(
    getCurrentWorkItemTimeline(item.timeline).map(({ type }) => type),
    ['moved_to_draft']
  )
  assert.equal(item.lifecycleState, 'draft')
})

test('an unfinished Run counts only until the Work Item returns to Draft', () => {
  const run = newRun(crypto.randomUUID(), { providerId: 'codex', modelId: 'gpt-5', effort: null })
  const failed = { ...run, status: 'failed' as const }
  const started = {
    type: 'implementation_started' as const,
    agentRunId: run.id,
    description: 'Implementation Run started.',
    payload: { target: run.profile.target, executionLimits: run.profile.executionLimits }
  }
  const target = run.profile.target
  const replanned = {
    type: 'planning_requested' as const,
    description: 'Planning requested.',
    payload: { estimateTarget: target, planningTarget: target }
  }
  const lifecycle = (...entries: WorkItemTimelineEntryInput[]): string =>
    getWorkItemLifecycle(workItem({ assistanceMode: true }, ...entries).timeline, [failed])
  assert.equal(lifecycle(started, replanned), 'implementing')
  assert.equal(
    lifecycle(started, { type: 'moved_to_draft', description: 'Reset to Draft.' }, replanned),
    'planning'
  )
})
