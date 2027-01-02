import { TurnClock } from '../../../src/main/workItems/TurnClock.ts'
import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import type { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { SavedState } from '../../../src/main/persistence/SavedState.ts'
import {
  newRun,
  recoverInterruptedWorkItem,
  WorkItemRuns
} from '../../../src/main/workItems/WorkItemRuns.ts'
import { workItemSchema, type WorkItemData } from '../../../src/shared/projects.ts'
import type { Run } from '../../../src/shared/workItems/runs.ts'
import type { TurnEnd } from '../../../src/shared/conversations.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'
import {
  removeTemporaryPersistence,
  saveProject,
  savedState,
  temporaryPersistence
} from '../../support/persistence.ts'

after(removeTemporaryPersistence)

const limitMessage = 'Run exceeded its wall-clock limit.'

interface RunFixture {
  runs: WorkItemRuns
  run: Run
  workItemId: string
  released: string[]
  announced: Promise<string>
  item: () => Promise<WorkItemData>
}

/** A Work Item whose only Implementation Run is active. */
async function activeRun(): Promise<RunFixture> {
  const persistence = temporaryPersistence()
  const projectId = randomUUID()
  await saveProject(persistence, projectId, 'repository')
  const run: Run = {
    ...newRun(randomUUID(), { providerId: 'codex', modelId: 'model', effort: null }),
    status: 'active'
  }
  const saved = workItemSchema.parse({
    id: randomUUID(),
    projectId,
    name: 'Feature',
    description: '',
    assistanceMode: true,
    ordering: 0,
    timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })],
    implementationRuns: [run]
  })
  const store = new SavedState(persistence)
  await store.update((state) => ({ ...state, workItems: [saved] }))
  const released: string[] = []
  let announce!: (workItemId: string) => void
  const announced = new Promise<string>((resolve) => (announce = resolve))
  const runs = new WorkItemRuns(store, {
    claim: () => {},
    describe: () => {},
    release: (runId) => released.push(runId),
    changed: async (workItemId) => announce(workItemId)
  })
  const item = async (): Promise<WorkItemData> => (await savedState(persistence)).workItems[0]
  return { runs, run, workItemId: saved.id, released, announced, item }
}

test('a Run that cannot start gives up its slot even when the failure cannot be saved', async () => {
  const released: string[] = []
  const persistence = {
    update: async () => ({ ok: false, error: { code: 'write_failed', message: 'Disk is full.' } })
  } as unknown as PersistenceService
  const runs = new WorkItemRuns(new SavedState(persistence), {
    claim: () => {},
    describe: () => {},
    release: (runId) => released.push(runId),
    changed: async () => {}
  })
  const run = newRun(randomUUID(), { providerId: 'codex', modelId: 'model', effort: null })
  await runs.abandon(randomUUID(), run.id, new UserFacingError('The agent could not start.'))
  assert.deepEqual(released, [run.id])
})

test('work that fails to start a Turn gives up the slot it claimed', async () => {
  const { runs, run, released } = await activeRun()
  assert.equal(await runs.claimFor(run.id, async () => 'started'), 'started')
  assert.deepEqual(released, [])
  await assert.rejects(
    runs.claimFor(run.id, async () => {
      throw new Error('No agent.')
    }),
    /No agent/
  )
  assert.deepEqual(released, [run.id])
})

test('continuing a Run fails it only once its Turn was attempted', async () => {
  const { runs, run, workItemId, released, item } = await activeRun()
  const session = { active: false, stop: async () => {} }
  const refuse = async (): Promise<never> => {
    throw new UserFacingError('Not now.')
  }
  await assert.rejects(runs.continue(session, workItemId, run, refuse, refuse), /Not now/)
  assert.equal((await item()).implementationRuns[0].status, run.status)
  await assert.rejects(runs.continue(session, workItemId, run, refuse), /Not now/)
  assert.equal((await item()).implementationRuns[0].status, 'failed')
  assert.deepEqual(released, [run.id, run.id])
})

test('the wall-clock limit stops a Turn that is still running', async (t) => {
  const { runs, run, workItemId, released } = await activeRun()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const stop = t.mock.fn<(endedBy?: TurnEnd, error?: unknown) => Promise<void>>(async () => {})
  runs.startDeadline({ active: true, stop }, workItemId, run)
  t.mock.timers.tick(run.profile.executionLimits.wallClockMinutes * 60_000 - 1)
  assert.equal(stop.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.deepEqual(stop.mock.calls[0].arguments, ['timeLimit', limitMessage])
  await new Promise(setImmediate)
  assert.deepEqual(released, [run.id])
})

test('the wall-clock limit fails a Run that has no active Turn', async (t) => {
  const { runs, run, workItemId, released, announced, item } = await activeRun()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  runs.startDeadline({ active: false, stop: async () => {} }, workItemId, run)
  t.mock.timers.tick(run.profile.executionLimits.wallClockMinutes * 60_000)
  t.mock.timers.reset()
  assert.equal(await announced, workItemId)
  const { implementationRuns, timeline } = await item()
  assert.equal(implementationRuns[0].status, 'failed')
  const failure = timeline.at(-1)
  assert.equal(failure?.type === 'implementation_error' && failure.payload.message, limitMessage)
  await new Promise(setImmediate)
  assert.deepEqual(released, [run.id])
})

test('releasing a Run cancels its wall-clock limit', async (t) => {
  const { runs, run, workItemId } = await activeRun()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const stop = t.mock.fn(async () => {})
  runs.startDeadline({ active: true, stop }, workItemId, run)
  runs.release(run.id)
  t.mock.timers.tick(run.profile.executionLimits.wallClockMinutes * 60_000)
  assert.equal(stop.mock.callCount(), 0)
})

test('waiting preserves the slot and the limit follows elapsed work after a clock jump', async (t) => {
  const { runs, run, workItemId, released } = await activeRun()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const clock = new TurnClock()
  const stop = t.mock.fn(async () => {})
  runs.startDeadline(
    {
      active: true,
      turnClock: clock,
      stop
    },
    workItemId,
    run
  )
  t.mock.timers.tick(1000)
  clock.setPending(1)
  t.mock.timers.tick(7200000)
  assert.equal(stop.mock.callCount(), 0)
  assert.deepEqual(released, [])
  clock.setPending(0)
  t.mock.timers.setTime(Date.now() + run.profile.executionLimits.wallClockMinutes * 60000)
  t.mock.timers.tick(1000)
  assert.equal(stop.mock.callCount(), 1)
})

test('finishing after a long wait does not expire the Run during its final save', async (t) => {
  const { runs, run, workItemId, released } = await activeRun()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const session = { active: false, turnClock: new TurnClock(), stop: async () => {} }
  runs.startDeadline(session, workItemId, run)
  session.turnClock = new TurnClock()
  session.active = true
  session.turnClock.setPending(1)
  t.mock.timers.tick(7200000)
  session.turnClock.setPending(0)
  session.turnClock.stop()
  session.active = false
  t.mock.timers.tick(1000)
  await new Promise(setImmediate)
  assert.deepEqual(released, [])
  runs.release(run.id)
})

test('a Review that was starting when the application closed saves why it failed', async () => {
  const { item } = await activeRun()
  const review = newRun(randomUUID(), { providerId: 'codex', modelId: 'model', effort: null })
  const recovered = recoverInterruptedWorkItem(
    { ...(await item()), reviewRuns: [review] },
    new Set()
  )
  assert.equal(recovered.reviewRuns[0].status, 'failed')
  const saved = recovered.timeline.at(-1)
  assert.equal(saved?.type, 'implementation_error')
  assert.equal(saved?.agentRunId, review.id)
})
