import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildPullRequestDescription } from '../../../../src/main/integrations/github/pullRequestDescription.ts'
import { externalTaskSchema } from '../../../../src/shared/integrations/taskSources/externalTask.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry
} from '../../../../src/shared/workItems/workItemTimeline.ts'
import type { CheckResult } from '../../../../src/shared/workItems/checks.ts'

const summaries = {
  implementation: 'Added due dates.',
  review: 'Reviewed requirements and standards.'
}

test('PR descriptions preserve the Work Item verbatim and nest generated summary headings', () => {
  const description = '  Original wording.\n\n# Original heading\n\n- Keep **this** exactly.  \n'
  const externalTask = externalTaskSchema.parse({
    vendor: 'clickup',
    id: 'abc123',
    accountId: 1,
    listId: '1',
    listIds: ['1'],
    keptRoute: null,
    url: 'https://app.clickup.com/t/abc123',
    status: 'open',
    assignees: [],
    priority: null,
    dueDate: null,
    syncedAt: new Date().toISOString(),
    availability: 'assigned',
    notice: null,
    keptAssignment: null,
    touched: true,
    archived: false,
    lastEvent: null,
    postedPRs: [],
    writeError: null
  })
  const body = buildPullRequestDescription(
    { description, externalTask, timeline: [] },
    {
      implementation:
        '# Behavior\n\nAdded due dates.\n\n## Details\n\nPreserves completed-task behavior.\n\n```md\n# Literal example\n```',
      review: 'Conclusions\n===========\n\nReviewed compliance.'
    }
  )
  assert.ok(body.startsWith(`## Work Item\n\n${description}\n\n## Implementation\n\n`))
  assert.ok(body.includes('### Behavior\n'))
  assert.ok(body.includes('#### Details\n'))
  assert.ok(body.includes('```md\n# Literal example\n```'))
  assert.ok(body.includes('## Review\n\n### Conclusions\n'))
  assert.ok(body.endsWith('ClickUp: CU-abc123'))
  const referenced = buildPullRequestDescription(
    { description: 'Task CU-abc123', externalTask, timeline: [] },
    summaries
  )
  assert.equal(referenced.match(/CU-abc123/g)?.length, 1)
})

test('verification reports only the latest failures, once per check, from the current batch and Run', () => {
  const runId = randomUUID()
  const checkId = randomUUID()
  const recoveredId = randomUUID()
  const now = new Date().toISOString()
  const result = (
    id: string,
    name: string,
    outcome: CheckResult['outcome'],
    exitCode: number
  ): CheckResult => ({
    checkId: id,
    name,
    command: 'test',
    workingDirectory: 'repo',
    startedAt: now,
    finishedAt: now,
    exitCode,
    stdout: '',
    stderr: '',
    outcome
  })
  const event = (value: CheckResult, id = runId): WorkItemTimelineEntry =>
    createWorkItemTimelineEntry({
      type: value.outcome === 'pass' ? 'check_successful' : 'check_failed',
      agentRunId: id,
      description: `${value.name}: ${value.outcome}`,
      payload: value
    })
  const timeline = [
    createWorkItemTimelineEntry({
      type: 'checks_started',
      agentRunId: runId,
      description: 'Earlier batch'
    }),
    event(result(randomUUID(), 'Old failure', 'fail', 1)),
    createWorkItemTimelineEntry({
      type: 'checks_started',
      agentRunId: runId,
      description: 'Current batch'
    }),
    event(result(recoveredId, 'Recovered check', 'fail', 1)),
    event(result(recoveredId, 'Recovered check', 'pass', 0)),
    event(result(checkId, 'Typecheck', 'fail', 1)),
    event(result(checkId, 'Typecheck', 'fail', 2)),
    event(result(randomUUID(), 'Other Run', 'fail', 1), randomUUID())
  ]
  const body = buildPullRequestDescription({ description: 'Task', timeline }, summaries, runId)
  const verification = body.split('## Verification\n\n')[1]
  assert.equal(verification, '- Typecheck: fail (exit code 2).')
})

test('the verification section remains when checks pass and oversized Work Items are never truncated', () => {
  const description = `${'x'.repeat(64000)}END`
  const body = buildPullRequestDescription({ description, timeline: [] }, summaries)
  assert.ok(body.includes(description))
  assert.ok(body.endsWith('## Verification\n\nNo failed automated checks.'))
  assert.throws(
    () => buildPullRequestDescription({ description: 'x'.repeat(66000), timeline: [] }, summaries),
    /will not be truncated/
  )
})
