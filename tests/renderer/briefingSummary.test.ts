import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { afterEach, beforeEach } from 'node:test'
import type { ActiveWork } from '../../src/shared/activeWork.ts'
import type { AttentionEntry } from '../../src/shared/attention.ts'
import type { ConversationSummary } from '../../src/shared/conversations.ts'
import type { ExternalTask } from '../../src/shared/integrations/taskSources/externalTask.ts'
import type { CheckOutcome } from '../../src/shared/workItems/checks.ts'
import type { Run } from '../../src/shared/workItems/runs.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../src/shared/workItems/workItemTimeline.ts'
import { toWorkItem, type WorkItem } from '../../src/renderer/src/models/WorkItem.ts'
import type {
  BriefingGroup,
  BriefingRecords
} from '../../src/renderer/src/components/briefing/briefingItem.ts'
import { summarizeBriefing } from '../../src/renderer/src/components/briefing/briefingSummary.ts'

const today = '2026-06-11'
const alpha = { id: randomUUID(), name: 'Alpha' }
const beta = { id: randomUUID(), name: 'Beta' }

const timeZone = process.env.TZ
beforeEach(() => {
  process.env.TZ = 'UTC'
})
afterEach(() => {
  if (timeZone === undefined) delete process.env.TZ
  else process.env.TZ = timeZone
})

type Event = [timestamp: string, entry: WorkItemTimelineEntryInput]

const created: Event = [
  '2026-06-01T08:00:00.000Z',
  { type: 'work_item_created', description: 'Created.' }
]

function moved(
  timestamp: string,
  type: 'moved_to_draft' | 'moved_to_planning' | 'moved_to_review' | 'moved_to_complete'
): Event {
  return [timestamp, { type, description: 'Moved.' }]
}

function started({ id, profile }: Run): WorkItemTimelineEntryInput {
  return {
    type: 'implementation_started',
    description: 'Started.',
    agentRunId: id,
    payload: { target: profile.target, executionLimits: profile.executionLimits }
  }
}

function runFailed(timestamp: string, agentRunId: string): Event {
  return [
    timestamp,
    {
      type: 'implementation_error',
      description: 'Run failed.',
      agentRunId,
      payload: { message: 'The provider stopped.', terminal: true }
    }
  ]
}

function planningEvent(
  timestamp: string,
  type: 'planning_failed' | 'implementation_plan_ready'
): Event {
  return [
    timestamp,
    type === 'planning_failed'
      ? { type, description: 'Planning failed.', payload: { message: 'The provider stopped.' } }
      : { type, description: 'Plan ready.', payload: '# Plan' }
  ]
}

/** A merge that Cubit noticed at a moment, and completed the Work Item. */
function merged(timestamp: string, mergedAt = timestamp): Event[] {
  return [
    [
      timestamp,
      {
        type: 'pull_request_merged',
        description: 'Merged.',
        payload: { repositoryId: 1, number: 42, state: 'merged', draft: false, mergedAt }
      }
    ],
    [timestamp, { type: 'task_completed', description: 'Completed.' }]
  ]
}

function checked(timestamp: string, name: string, outcome: CheckOutcome): Event[] {
  const check = { id: randomUUID(), name, script: 'true' }
  return [
    [timestamp, { type: 'checks_started', description: 'Started.', payload: [check] }],
    [
      timestamp,
      {
        type: outcome === 'pass' ? 'check_successful' : 'check_failed',
        description: 'Checked.',
        payload: {
          checkId: check.id,
          name,
          command: 'true',
          workingDirectory: '/tmp',
          startedAt: timestamp,
          finishedAt: timestamp,
          exitCode: 1,
          stdout: '',
          stderr: '',
          outcome
        }
      }
    ]
  ]
}

function workItem(name: string, events: Event[] = [], overrides: Partial<WorkItem> = {}): WorkItem {
  const timeline: WorkItemTimelineEntry[] = [created, ...events].map(([timestamp, entry]) =>
    createWorkItemTimelineEntry(entry, timestamp)
  )
  return toWorkItem({
    id: randomUUID(),
    projectId: alpha.id,
    name,
    description: '',
    assistanceMode: false,
    ordering: 0,
    timeline,
    promotion: null,
    manualPlanningResult: null,
    workspace: null,
    implementationRuns: [],
    reviewRuns: [],
    ...overrides
  })
}

function run(status: Run['status'], startedAt: string, finishedAt: string | null): Run {
  return {
    id: randomUUID(),
    profile: {
      target: { providerId: 'codex', modelId: 'model', effort: 'low' },
      accessScope: 'workspace-write',
      interactionMode: 'autonomous',
      executionLimits: { wallClockMinutes: 90 }
    },
    status,
    startedAt,
    finishedAt,
    turnId: null,
    stageResult: null,
    actionLedger: []
  }
}

function conversation(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: randomUUID(),
    projectId: alpha.id,
    title: 'Conversation',
    titleIsCustom: false,
    status: 'idle',
    createdAt: '2026-06-10T08:00:00.000Z',
    updatedAt: '2026-06-10T08:00:00.000Z',
    target: null,
    workItemId: null,
    purpose: 'general',
    latestMessageId: null,
    pendingPermission: false,
    ...overrides
  }
}

function permission(since: string, overrides: Partial<AttentionEntry> = {}): AttentionEntry {
  const activityId = randomUUID()
  return {
    id: `permission:${activityId}`,
    kind: 'permission',
    group: 'needsAttention',
    title: 'Update the docs',
    reason: 'pnpm test',
    note: null,
    actionLabel: 'Open Conversation',
    projectId: alpha.id,
    since,
    source: { conversationId: randomUUID(), turnId: randomUUID(), activityId },
    ...overrides
  }
}

function summarize(
  records: Partial<BriefingRecords>,
  day = today
): ReturnType<typeof summarizeBriefing> {
  return summarizeBriefing(
    {
      projects: [alpha, beta],
      workItems: [],
      ideas: [],
      conversations: [],
      attention: [],
      activeWork: [],
      ...records
    },
    day
  )
}

/** One line per item: Project, title, detail and whether its action is still open. */
function lines(groups: BriefingGroup[]): string[] {
  return groups.flatMap(({ name, items }) =>
    items.map(
      ({ title, detail, stillOpen }) =>
        `${name}: ${title}, ${detail}${stillOpen ? ' (still open)' : ''}`
    )
  )
}

test('a merge is under Yesterday and both open actions are linked once under Today', () => {
  const failed = workItem(
    'Fix login',
    [
      moved('2026-06-10T09:00:00.000Z', 'moved_to_review'),
      ...checked('2026-06-10T10:00:00.000Z', 'test', 'fail')
    ],
    { projectId: beta.id }
  )
  const attention = [permission('2026-06-10T22:00:00.000Z')]
  const briefing = summarize({
    workItems: [workItem('Add search', merged('2026-06-10T12:00:00.000Z')), failed],
    attention
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Update the docs, pnpm test',
    'Beta: Fix login, test failed'
  ])
  assert.deepEqual(lines(briefing.yesterday), [
    'Alpha: Add search, Pull request #42 merged',
    'Alpha: Update the docs, pnpm test (still open)',
    'Beta: Fix login, test failed (still open)'
  ])
  const { conversationId, turnId, activityId } = attention[0].source
  assert.deepEqual(briefing.today[0].items[0].link, {
    kind: 'place',
    place: { kind: 'request', conversationId, turnId, activityId }
  })
})

test('only the state that a Work Item had at the end of yesterday counts as completed', () => {
  const briefing = summarize({
    workItems: [
      workItem('Finished', [moved('2026-06-10T10:00:00.000Z', 'moved_to_complete')]),
      workItem('Reopened today', [
        moved('2026-06-10T10:00:00.000Z', 'moved_to_complete'),
        moved('2026-06-11T07:00:00.000Z', 'moved_to_planning')
      ]),
      workItem('Dropped there by mistake', [
        moved('2026-06-10T10:00:00.000Z', 'moved_to_complete'),
        moved('2026-06-10T10:01:00.000Z', 'moved_to_draft')
      ]),
      workItem('Finished earlier', [moved('2026-06-09T10:00:00.000Z', 'moved_to_complete')]),
      workItem('Finished today', [moved('2026-06-11T07:00:00.000Z', 'moved_to_complete')])
    ]
  })
  assert.deepEqual(lines(briefing.yesterday), [
    'Alpha: Finished, Completed',
    'Alpha: Reopened today, Completed'
  ])
})

test('a merge belongs to the day it happened on GitHub, whenever Cubit noticed it', () => {
  const workItems = [
    workItem('Add search', merged('2026-06-11T07:00:00.000Z', '2026-06-10T20:00:00.000Z'))
  ]
  assert.deepEqual(lines(summarize({ workItems }).yesterday), [
    'Alpha: Add search, Pull request #42 merged'
  ])
  assert.deepEqual(summarize({ workItems }, '2026-06-12').yesterday, [])
})

test('a failed or stopped Run is an open blocker until its stage goes on', () => {
  const failedRun = run('failed', '2026-06-10T08:00:00.000Z', '2026-06-10T09:00:00.000Z')
  const failure: Event[] = [
    ['2026-06-10T08:00:00.000Z', started(failedRun)],
    runFailed('2026-06-10T09:00:00.000Z', failedRun.id)
  ]
  const blocked = workItem('Blocked', failure, { implementationRuns: [failedRun] })
  const implementation = conversation({ workItemId: blocked.id, purpose: 'implementation' })
  const stoppedRun = run('paused', '2026-06-10T08:00:00.000Z', null)
  const stopped = workItem('Stopped', [['2026-06-10T08:00:00.000Z', started(stoppedRun)]], {
    implementationRuns: [stoppedRun]
  })
  // A Review that was running when Cubit closed leaves no entry in the timeline.
  const restarted = workItem('Restarted', [moved('2026-06-10T07:00:00.000Z', 'moved_to_review')], {
    reviewRuns: [run('failed', '2026-06-10T08:00:00.000Z', '2026-06-10T09:00:00.000Z')]
  })
  const cancelled = workItem('Cancelled', [], {
    implementationRuns: [run('cancelled', '2026-06-10T08:00:00.000Z', '2026-06-10T09:00:00.000Z')]
  })
  const returned = workItem(
    'Returned',
    [
      ...failure,
      moved('2026-06-11T07:00:00.000Z', 'moved_to_draft'),
      moved('2026-06-11T07:01:00.000Z', 'moved_to_review')
    ],
    { implementationRuns: [failedRun] }
  )
  const briefing = summarize({
    workItems: [blocked, stopped, restarted, cancelled, returned],
    conversations: [
      implementation,
      conversation({
        workItemId: stopped.id,
        purpose: 'implementation',
        status: 'interrupted',
        updatedAt: '2026-06-10T08:30:00.000Z'
      })
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Blocked, Implementation failed',
    'Alpha: Stopped, Implementation was interrupted',
    'Alpha: Restarted, Review failed',
    'Alpha: Returned, Review'
  ])
  assert.deepEqual(briefing.today[0].items[0].link, {
    kind: 'tab',
    content: { kind: 'conversation', entityId: implementation.id, projectId: alpha.id }
  })
  assert.deepEqual(lines(briefing.yesterday), [
    'Alpha: Returned, Implementation failed',
    'Alpha: Blocked, Implementation failed (still open)',
    'Alpha: Stopped, Implementation was interrupted (still open)',
    'Alpha: Restarted, Review failed (still open)'
  ])
})

test('a failure stays under Yesterday after its Run was retried', () => {
  // A retry continues the same Run and clears when it finished.
  const retriedRun = run('active', '2026-06-11T07:00:00.000Z', null)
  const againRun = run('failed', '2026-06-11T07:00:00.000Z', '2026-06-11T08:00:00.000Z')
  const implementing = ({ id }: Run): Event[] => [
    ['2026-06-10T08:00:00.000Z', started({ ...retriedRun, id })],
    runFailed('2026-06-10T09:00:00.000Z', id),
    runFailed('2026-06-10T10:00:00.000Z', id)
  ]
  const briefing = summarize({
    workItems: [
      workItem('Retried', implementing(retriedRun), { implementationRuns: [retriedRun] }),
      workItem(
        'Failed again',
        [...implementing(againRun), runFailed('2026-06-11T08:00:00.000Z', againRun.id)],
        { implementationRuns: [againRun] }
      )
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Failed again, Implementation failed',
    'Alpha: Retried, In progress'
  ])
  assert.deepEqual(lines(briefing.yesterday), [
    'Alpha: Retried, Implementation failed',
    'Alpha: Failed again, Implementation failed'
  ])
})

test('planning that failed or was stopped blocks its Work Item until it goes on', () => {
  const at = '2026-06-10T08:00:00.000Z'
  const planned = (name: string, ...events: Event[]): WorkItem =>
    workItem(name, [moved(at, 'moved_to_planning'), ...events])
  const failed = planned('Failed')
  const stopped = planned('Stopped')
  const estimate = planned('Estimate', planningEvent(at, 'planning_failed'))
  const retrying = planned('Retrying', planningEvent(at, 'planning_failed'))
  const ready = planned(
    'Ready',
    planningEvent(at, 'planning_failed'),
    planningEvent(at, 'implementation_plan_ready')
  )
  const briefing = summarize({
    workItems: [failed, stopped, estimate, retrying, ready],
    conversations: [
      conversation({ status: 'failed', workItemId: failed.id, purpose: 'planning' }),
      conversation({ status: 'interrupted', workItemId: stopped.id, purpose: 'planning' }),
      conversation({ status: 'active', workItemId: retrying.id, purpose: 'planning' }),
      conversation({ status: 'failed', title: 'Old question' })
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Failed, Planning failed',
    'Alpha: Stopped, Planning was interrupted',
    'Alpha: Estimate, Planning failed',
    'Alpha: Retrying, Planning',
    'Alpha: Ready, Planning'
  ])
})

test('an Inbox entry that opens nothing is still an action of today', () => {
  const entry = permission('2026-06-10T22:00:00.000Z', { projectId: null, source: {} })
  const briefing = summarize({ attention: [entry] })
  assert.deepEqual(lines(briefing.today), ['No Project: Update the docs, pnpm test'])
  assert.deepEqual(lines(briefing.yesterday), [
    'No Project: Update the docs, pnpm test (still open)'
  ])
})

test('a check that was cancelled, passed or belongs to an earlier stage blocks nothing', () => {
  const at = '2026-06-10T10:00:00.000Z'
  const review = moved('2026-06-10T09:00:00.000Z', 'moved_to_review')
  const briefing = summarize({
    workItems: [
      workItem('Cancelled', [review, ...checked(at, 'test', 'cancelled')]),
      workItem('Fixed', [review, ...checked(at, 'test', 'fail'), ...checked(at, 'test', 'pass')]),
      workItem('Slow', [review, ...checked(at, 'test', 'timeout')]),
      workItem('Done', [
        review,
        ...checked(at, 'test', 'fail'),
        moved('2026-06-11T07:00:00.000Z', 'moved_to_complete')
      ]),
      workItem('Sent back', [
        review,
        ...checked(at, 'test', 'fail'),
        ['2026-06-11T07:00:00.000Z', { type: 'moved_to_implementing', description: 'Moved.' }]
      ])
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Slow, test timed out',
    'Alpha: Cancelled, Review',
    'Alpha: Fixed, Review',
    'Alpha: Sent back, In progress'
  ])
})

test('an action that Inbox lists is not derived again from its Work Item', () => {
  const failedRun = run('failed', '2026-06-11T06:00:00.000Z', '2026-06-11T07:00:00.000Z')
  const at = '2026-06-11T07:00:00.000Z'
  const unchecked = workItem('Checks', [
    moved(at, 'moved_to_review'),
    ...checked(at, 'test', 'fail')
  ])
  const stopped = workItem('Run', [['2026-06-11T06:00:00.000Z', started(failedRun)]], {
    implementationRuns: [failedRun]
  })
  const implementation = conversation({ workItemId: stopped.id, purpose: 'implementation' })
  const briefing = summarize({
    workItems: [unchecked, stopped],
    conversations: [implementation],
    attention: [
      permission(at, {
        id: 'failedCheck:1',
        kind: 'failedCheck',
        reason: 'test failed',
        source: { workItemId: unchecked.id, checkId: randomUUID() }
      }),
      permission(at, {
        id: 'failedRun:1',
        kind: 'failedRun',
        reason: 'The provider stopped',
        source: { workItemId: stopped.id, conversationId: implementation.id }
      })
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Checks, test failed',
    'Alpha: Run, The provider stopped'
  ])
})

test('linked tasks appear when they are due, with their day in the current time zone', () => {
  const due = (name: string, moment: string, events: Event[] = []): WorkItem =>
    workItem(name, events, {
      externalTask: { vendor: 'clickup', dueDate: String(Date.parse(moment)) } as ExternalTask
    })
  const records = {
    workItems: [
      due('Overdue', '2026-06-09T12:00:00.000Z', [
        moved('2026-06-09T08:00:00.000Z', 'moved_to_planning')
      ]),
      due('Late evening', '2026-06-11T22:30:00.000Z'),
      due('Next week', '2026-06-18T12:00:00.000Z'),
      due('Done', '2026-06-10T12:00:00.000Z', [
        moved('2026-06-08T08:00:00.000Z', 'moved_to_complete')
      ]),
      workItem('Archived', [moved('2026-06-09T08:00:00.000Z', 'moved_to_planning')], {
        archivedAt: '2026-06-09T09:00:00.000Z'
      }),
      workItem('No task')
    ]
  }
  assert.deepEqual(lines(summarize(records).today), [
    'Alpha: Overdue, Overdue since 2026-06-09 · Planning',
    'Alpha: Late evening, Due today · Backlog'
  ])
  process.env.TZ = 'Europe/Warsaw'
  assert.deepEqual(lines(summarize(records).today), [
    'Alpha: Overdue, Overdue since 2026-06-09 · Planning'
  ])
})

test('running agents appear with their Work Item, Conversation or Idea, each once', () => {
  const planned = workItem('Plan me', [moved('2026-06-11T06:00:00.000Z', 'moved_to_planning')])
  const question = conversation({ title: 'How does login work?', projectId: beta.id })
  const discussion = conversation({ projectId: null })
  const idea = { id: randomUUID(), title: 'Offline mode', conversationIds: [discussion.id] }
  const asking = permission('2026-06-11T07:00:00.000Z')
  const active = (source: Partial<ActiveWork>): ActiveWork => ({
    id: randomUUID(),
    activity: 'answering',
    usesRunPlace: false,
    waiting: false,
    projectId: null,
    workItemId: null,
    ideaId: null,
    conversationId: null,
    providerId: null,
    sessionId: null,
    startedAt: '2026-06-11T07:00:00.000Z',
    ...source
  })
  const briefing = summarize({
    workItems: [planned],
    conversations: [question, discussion],
    ideas: [idea],
    attention: [asking],
    activeWork: [
      active({ projectId: alpha.id, workItemId: planned.id, conversationId: randomUUID() }),
      active({ projectId: beta.id, conversationId: question.id }),
      active({ ideaId: idea.id, conversationId: discussion.id }),
      active({ projectId: alpha.id, conversationId: asking.source.conversationId, waiting: true }),
      active({ activity: 'updating', providerId: 'codex' }),
      active({ activity: 'terminal', projectId: alpha.id, sessionId: 'shell' })
    ]
  })
  assert.deepEqual(lines(briefing.today), [
    'Alpha: Update the docs, pnpm test',
    'Alpha: Plan me, Planning · Agent working',
    'Beta: How does login work?, Agent working',
    'No Project: Offline mode, Agent working'
  ])
  assert.deepEqual(briefing.today[2].items[0].link, {
    kind: 'tab',
    content: { kind: 'idea', entityId: idea.id }
  })
})

test('events around a clock change are each listed on exactly one day', () => {
  process.env.TZ = 'Europe/Warsaw'
  for (const [before, day, after, first, last] of [
    // 23 hours, from 00:00+01:00 to 23:59+02:00.
    ['2026-03-28', '2026-03-29', '2026-03-30', '2026-03-28T23:00:00Z', '2026-03-29T21:59:59Z'],
    // 25 hours, from 00:00+02:00 to 23:59+01:00.
    ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-24T22:00:00Z', '2026-10-25T22:59:59Z']
  ]) {
    const hour = 3_600_000
    const moments: string[] = []
    for (let at = Date.parse(first); at <= Date.parse(last); at += hour)
      moments.push(new Date(at).toISOString())
    moments.push(new Date(last).toISOString())
    const workItems = moments.map((at) => workItem(at, [moved(at, 'moved_to_complete')]))
    const titles = (shown: string): string[] =>
      summarize({ workItems }, shown).yesterday.flatMap(({ items }) =>
        items.map(({ title }) => title)
      )
    assert.deepEqual(titles(after), moments)
    assert.deepEqual(titles(day), [])
    assert.deepEqual(titles(before), [])
  }
})

test('a new time zone moves an event to its new day without repeating it', () => {
  const late = workItem('Late', [moved('2026-06-10T23:30:00.000Z', 'moved_to_complete')])
  const shownOn = (): string[] =>
    ['2026-06-10', '2026-06-11', '2026-06-12'].filter(
      (day) => summarize({ workItems: [late] }, day).yesterday.length
    )
  assert.deepEqual(shownOn(), ['2026-06-11'])
  process.env.TZ = 'Asia/Tokyo'
  assert.deepEqual(shownOn(), ['2026-06-12'])
})
