import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { conversationEntries } from '../../../src/main/attention/conversationEntries.ts'
import type { PersistedAppState } from '../../../src/main/persistence/PersistenceService.ts'
import { newRun } from '../../../src/main/workItems/WorkItemRuns.ts'
import { attentionEntrySchema, type AttentionEntry } from '../../../src/shared/attention.ts'
import {
  conversationRecordSchema,
  type ConversationRecord,
  type ConversationTurnRecord
} from '../../../src/shared/conversations.ts'
import { workItemSchema, type WorkItemData } from '../../../src/shared/projects.ts'
import type { Run } from '../../../src/shared/workItems/runs.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../src/shared/workItems/workItemTimeline.ts'

const target = { providerId: 'codex' as const, modelId: 'gpt-5-codex', effort: null }
const projectId = randomUUID()

/** A time on the day of these tests, so that larger minutes are later. */
const at = (minute: number): string => new Date(Date.UTC(2027, 0, 2, 14, minute)).toISOString()

const event = (minute: number, input: WorkItemTimelineEntryInput): WorkItemTimelineEntry =>
  createWorkItemTimelineEntry(input, at(minute))

const moved = (
  minute: number,
  type: 'moved_to_draft' | 'moved_to_complete' | 'implementation_accepted'
): WorkItemTimelineEntry => event(minute, { type, description: 'Moved.' })

const started = (minute: number, runId: string): WorkItemTimelineEntry =>
  event(minute, {
    type: 'implementation_started',
    agentRunId: runId,
    description: 'Implementation Run started.',
    payload: { target, executionLimits: { wallClockMinutes: 90 } }
  })

const failed = (minute: number, runId: string, message: string): WorkItemTimelineEntry =>
  event(minute, {
    type: 'implementation_error',
    agentRunId: runId,
    description: 'Run failed.',
    payload: { message, terminal: true }
  })

function run(
  status: Run['status'],
  finished: number | null = null,
  id: string = randomUUID()
): Run {
  return { ...newRun(id, target), status, finishedAt: finished === null ? null : at(finished) }
}

function turn(
  minute: number,
  status: ConversationTurnRecord['status'],
  details: Partial<ConversationTurnRecord> = {}
): ConversationTurnRecord {
  return {
    id: randomUUID(),
    messages: [],
    activities: [],
    promptOrigin: 'user',
    attachmentNames: [],
    attachmentMimeTypes: [],
    status,
    error: null,
    runId: null,
    createdAt: at(minute),
    updatedAt: at(minute + 1),
    ...details
  }
}

function conversation(
  turns: ConversationTurnRecord[],
  details: Partial<ConversationRecord> = {}
): ConversationRecord {
  return conversationRecordSchema.parse({
    id: randomUUID(),
    projectId,
    title: 'Explain the login',
    titleIsCustom: true,
    turns,
    selectedTurnId: null,
    status: turns.at(-1)?.status ?? 'idle',
    error: null,
    createdAt: at(0),
    updatedAt: at(0),
    provider: { threadId: null, turnId: null },
    target,
    ...details
  })
}

function workItem(
  timeline: WorkItemTimelineEntry[],
  details: Partial<WorkItemData> = {}
): WorkItemData {
  return workItemSchema.parse({
    id: randomUUID(),
    projectId,
    name: 'Fix login redirect',
    description: '',
    assistanceMode: true,
    ordering: 0,
    timeline: [
      event(0, { type: 'work_item_created', description: 'Work Item created.' }),
      ...timeline
    ],
    ...details
  })
}

async function entries(state: Partial<PersistedAppState>): Promise<AttentionEntry[]> {
  const read = conversationEntries({
    cachedState: () => ({ ideas: [], projects: [], conversations: [], workItems: [], ...state })
  })
  return (await read()).map((entry) => attentionEntrySchema.parse(entry))
}

/** An Implementation that failed at 14:10, and whatever happened to it afterwards. */
async function afterFailure(
  current: (runId: string) => {
    run?: Run
    events?: WorkItemTimelineEntry[]
    turns?: ConversationTurnRecord[]
    item?: Partial<WorkItemData>
    conversation?: Partial<ConversationRecord>
  }
): Promise<AttentionEntry[]> {
  const first = run('failed', 10)
  const next = current(first.id)
  const item = workItem(
    [
      started(5, first.id),
      failed(10, first.id, 'Codex ran out of credits.'),
      ...(next.events ?? [])
    ],
    { implementationRuns: [next.run ?? first], ...next.item }
  )
  const implementation = conversation(
    [turn(6, 'failed', { runId: first.id, error: 'Codex is offline.' }), ...(next.turns ?? [])],
    { workItemId: item.id, purpose: 'implementation', ...next.conversation }
  )
  return entries({ workItems: [item], conversations: [implementation] })
}

test('a failed Run is listed once with its Stage, saved reason and Conversation', async () => {
  const first = run('failed', 10)
  const item = workItem([started(5, first.id), failed(10, first.id, 'Codex ran out of credits.')], {
    implementationRuns: [first]
  })
  const implementation = conversation([turn(6, 'failed', { runId: first.id })], {
    workItemId: item.id,
    purpose: 'implementation'
  })
  assert.deepEqual(await entries({ workItems: [item], conversations: [implementation] }), [
    {
      id: `failedRun:${item.id}`,
      kind: 'failedRun',
      group: 'needsAttention',
      title: 'Fix login redirect',
      reason: 'Implementation failed: Codex ran out of credits.',
      note: null,
      actionLabel: 'Open Conversation',
      projectId,
      since: at(10),
      source: { workItemId: item.id, conversationId: implementation.id }
    }
  ])
})

test('a failed Run stays while its retry is working', async () => {
  const [entry, ...others] = await afterFailure((id) => ({
    run: run('active', null, id),
    turns: [turn(20, 'active', { runId: id })]
  }))
  assert.equal(others.length, 0)
  assert.equal(entry.note, 'Retry is running')
  assert.equal(entry.reason, 'Implementation failed: Codex ran out of credits.')
  assert.equal(entry.since, at(10))
})

test('a failed Run leaves when its retry completes', async () => {
  assert.deepEqual(
    await afterFailure((id) => ({
      run: run('active', null, id),
      turns: [turn(20, 'completed', { runId: id })]
    })),
    []
  )
  // A later message in the same Run is not another retry.
  assert.deepEqual(
    await afterFailure((id) => ({
      run: run('active', null, id),
      turns: [turn(20, 'completed', { runId: id }), turn(30, 'active', { runId: id })]
    })),
    []
  )
})

test('a retry that fails as well leaves one entry with the newer reason', async () => {
  const listed = await afterFailure((id) => ({
    run: run('failed', 25, id),
    events: [failed(25, id, 'The network is down.')],
    turns: [turn(20, 'failed', { runId: id })]
  }))
  assert.deepEqual(
    listed.map(({ reason, since, note }) => ({ reason, since, note })),
    [{ reason: 'Implementation failed: The network is down.', since: at(25), note: null }]
  )
})

test('stopping the retry keeps the failure that it did not resolve', async () => {
  const listed = await afterFailure((id) => ({
    run: run('paused', null, id),
    turns: [turn(20, 'interrupted', { runId: id, endedBy: 'user' })]
  }))
  assert.deepEqual(
    listed.map(({ reason, note }) => ({ reason, note })),
    [{ reason: 'Implementation failed: Codex ran out of credits.', note: null }]
  )
})

test('a failed Run leaves when its Stage is accepted or the Work Item no longer needs it', async () => {
  const left = {
    accepted: afterFailure((id) => ({
      run: run('completed', 30, id),
      events: [moved(30, 'implementation_accepted')]
    })),
    'moved back': afterFailure(() => ({ events: [moved(30, 'moved_to_draft')] })),
    completed: afterFailure(() => ({ events: [moved(30, 'moved_to_complete')] })),
    archived: afterFailure(() => ({ item: { archivedAt: at(30) } })),
    'went back to an earlier version': afterFailure((id) => ({
      run: run('active', null, id),
      turns: [turn(40, 'active', { runId: id })],
      conversation: {
        earlierAttempts: [
          {
            id: randomUUID(),
            createdAt: at(30),
            afterTurnId: null,
            turns: [turn(6, 'failed', { runId: id })]
          }
        ]
      }
    }))
  }
  for (const [reason, listed] of Object.entries(left)) assert.deepEqual(await listed, [], reason)
})

test('going back to a version saved on a failed Turn lists that failure again', async () => {
  const listed = await afterFailure((id) => ({
    run: run('failed', 10, id),
    conversation: {
      earlierAttempts: [
        {
          id: randomUUID(),
          createdAt: at(30),
          afterTurnId: null,
          turns: [turn(20, 'completed', { runId: id })]
        }
      ]
    }
  }))
  assert.deepEqual(
    listed.map(({ reason, note }) => ({ reason, note })),
    [{ reason: 'Implementation failed: Codex is offline.', note: null }]
  )
})

test('a Run interrupted by an exit is listed, and one that the user stopped is not', async () => {
  const listed = async (
    endedBy: ConversationTurnRecord['endedBy']
  ): Promise<Pick<AttentionEntry, 'reason' | 'since'>[]> => {
    const paused = run('paused')
    const item = workItem([started(5, paused.id)], { implementationRuns: [paused] })
    const implementation = conversation(
      [turn(6, 'interrupted', { runId: paused.id, ...(endedBy ? { endedBy } : {}) })],
      { workItemId: item.id, purpose: 'implementation' }
    )
    return (await entries({ workItems: [item], conversations: [implementation] })).map(
      ({ reason, since }) => ({ reason, since })
    )
  }
  assert.deepEqual(await listed('user'), [])
  assert.deepEqual(await listed('quit'), [
    { reason: 'Implementation was interrupted when Cubit quit.', since: at(7) }
  ])
  assert.deepEqual(await listed('restart'), [
    { reason: 'Implementation was interrupted when Cubit restarted.', since: at(7) }
  ])
  assert.deepEqual(await listed(undefined), [
    { reason: 'Implementation was interrupted because the agent exited.', since: at(7) }
  ])
})

test('a Review is judged by its own Runs since the implementation was accepted', async () => {
  const implementation = run('completed', 10)
  const old = run('failed', 15)
  const current = run('active')
  const timeline = [
    started(5, implementation.id),
    moved(10, 'implementation_accepted'),
    failed(15, old.id, 'Checks could not start.')
  ]
  const reviewed = async (
    events: WorkItemTimelineEntry[],
    reviewRuns: Run[]
  ): Promise<Pick<AttentionEntry, 'reason' | 'note'>[]> =>
    (
      await entries({
        workItems: [
          workItem([...timeline, ...events], { implementationRuns: [implementation], reviewRuns })
        ]
      })
    ).map(({ reason, note }) => ({ reason, note }))
  const reason = 'Review failed: Checks could not start.'
  // A Review that failed before its first Turn has no Turn to point to.
  assert.deepEqual(await reviewed([], [old]), [{ reason, note: null }])
  assert.deepEqual(await reviewed([], [old, current]), [{ reason, note: 'Retry is running' }])
  // A new acceptance starts a new Review, which has not failed yet.
  assert.deepEqual(await reviewed([moved(20, 'implementation_accepted')], [old, current]), [])
})

test('a Conversation without a Run is listed only while its last Turn is a failed one', async () => {
  const failing = conversation([turn(5, 'failed', { error: 'Codex is not signed in.' })])
  assert.deepEqual(await entries({ conversations: [failing] }), [
    {
      id: `failedTurn:${failing.id}`,
      kind: 'failedTurn',
      group: 'needsAttention',
      title: 'Explain the login',
      reason: 'Codex is not signed in.',
      note: null,
      actionLabel: 'Open Conversation',
      projectId,
      since: at(6),
      source: { conversationId: failing.id }
    }
  ])
  const quiet = [
    conversation([turn(5, 'failed'), turn(10, 'active')]),
    conversation([turn(5, 'failed'), turn(10, 'completed')]),
    conversation([turn(5, 'interrupted', { endedBy: 'user' })]),
    conversation([turn(5, 'interrupted', { endedBy: 'quit' })]),
    conversation([turn(5, 'failed')], { archivedAt: at(20) }),
    conversation([])
  ]
  assert.deepEqual(await entries({ conversations: quiet }), [])
})

test('a failed planning Turn names its Stage and leaves when a plan is accepted', async () => {
  const planned = async (events: WorkItemTimelineEntry[]): Promise<string[]> => {
    const item = workItem(events)
    const planning = conversation([turn(5, 'failed', { error: 'Codex is not signed in.' })], {
      workItemId: item.id,
      purpose: 'planning'
    })
    return (await entries({ workItems: [item], conversations: [planning] })).map(
      ({ reason }) => reason
    )
  }
  assert.deepEqual(await planned([]), ['Planning failed: Codex is not signed in.'])
  assert.deepEqual(
    await planned([
      event(20, { type: 'implementation_plan_accepted', description: 'Plan accepted.' })
    ]),
    []
  )
})

test('queued Runs, working agents and finished work create no entry', async () => {
  const waiting = run('starting')
  const working = run('active')
  const items = [waiting, working].map((current) =>
    workItem([started(5, current.id)], { implementationRuns: [current] })
  )
  assert.deepEqual(
    await entries({
      workItems: [...items, workItem([])],
      conversations: [
        conversation([turn(5, 'active', { runId: working.id })], {
          workItemId: items[1].id,
          purpose: 'implementation'
        }),
        conversation([turn(5, 'completed')])
      ]
    }),
    []
  )
})

test('saved state that could not be read is an error, not an empty list', () => {
  assert.throws(() => conversationEntries({ cachedState: () => undefined })())
})
