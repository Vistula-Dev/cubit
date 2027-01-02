import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import type { TurnClock } from './TurnClock.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationTurn,
  type TurnEnd
} from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../shared/workItems/workItemTimeline.ts'
import { reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import type { RunWork } from '../AgentRunSlot.ts'
import type { SavedState } from '../persistence/SavedState.ts'

type RunCollection = 'implementationRuns' | 'reviewRuns'

interface RunHooks {
  /** Reserves application-wide Run capacity, or throws if none is available. */
  claim: (runId: string) => void
  release: (runId: string) => void
  describe: (runId: string, read: () => RunWork) => void
  /** Announces the Conversations of a Work Item after its Run changed outside a Turn. */
  changed: (workItemId: string) => Promise<void>
}

/** The part of a Conversation that a Run needs in order to stop its Turn. */
interface RunSession {
  readonly active: boolean
  readonly turnClock?: TurnClock
  stop: (endedBy?: TurnEnd, error?: unknown) => Promise<void>
}

/** Owns the lifecycle of Implementation and Review Runs, including their slot and deadline. */
export class WorkItemRuns {
  private readonly deadlines = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly settledTurns = new Set<string>()
  private readonly recordedFailures = new Set<string>()
  private readonly store: SavedState
  private readonly hooks: RunHooks

  constructor(store: SavedState, hooks: RunHooks) {
    this.store = store
    this.hooks = hooks
  }

  claim(runId: string): void {
    this.hooks.claim(runId)
  }

  /** Says what a Run that holds a place is doing from now on. */
  describe(runId: string, read: () => RunWork): void {
    this.hooks.describe(runId, read)
  }

  /** Claims the slot for work that starts a Turn, and gives it up again if that work fails. */
  async claimFor<T>(runId: string, start: () => Promise<T>): Promise<T> {
    this.claim(runId)
    try {
      return await start()
    } catch (error) {
      this.release(runId)
      throw error
    }
  }

  /** Gives up the Run slot and its deadline. Releasing a Run twice is harmless. */
  release(runId: string): void {
    clearTimeout(this.deadlines.get(runId))
    this.deadlines.delete(runId)
    this.hooks.release(runId)
  }

  /** Recheck elapsed work after each wake-up, including delayed callbacks after sleep. */
  startDeadline(session: RunSession, workItemId: string, run: Run): void {
    clearTimeout(this.deadlines.get(run.id))
    const previous = session.active ? undefined : session.turnClock
    const startedAt = Date.now()
    const limit = run.profile.executionLimits.wallClockMinutes * 60_000
    const check = (): void => {
      // The deadline is armed before send, so startup can fail without a Turn.
      const clock = session.turnClock === previous ? undefined : session.turnClock
      const remaining = limit - (clock?.elapsed() ?? Date.now() - startedAt)
      if (remaining <= 0) {
        void this.expire(session, workItemId, run.id).catch(reportUnexpectedError)
        return
      }
      const timer = setTimeout(
        check,
        clock?.snapshot.runningSince === null ? 1000 : Math.min(1000, remaining)
      )
      timer.unref()
      this.deadlines.set(run.id, timer)
    }
    check()
  }

  /**
   * Continues an earlier Run with another Turn. A Run whose Turn could not start has failed, but
   * `prepare` may still refuse without changing it.
   */
  async continue<T>(
    session: RunSession,
    workItemId: string,
    run: Run,
    send: () => Promise<T>,
    prepare: () => Promise<void> = async () => {}
  ): Promise<T> {
    await this.claimFor(run.id, prepare)
    try {
      await this.reopen(session, workItemId, run)
      return await send()
    } catch (error) {
      await this.abandon(workItemId, run.id, error)
      throw error
    }
  }

  private async reopen(session: RunSession, workItemId: string, run: Run): Promise<void> {
    await this.store.updateItem(workItemId, (item) =>
      changeRun(item, run.id, (saved) => ({
        ...saved,
        profile: run.profile,
        status: 'active',
        startedAt: new Date().toISOString(),
        finishedAt: null
      }))
    )
    this.startDeadline(session, workItemId, run)
  }

  /**
   * Ends a Run that could not start its Turn. The caller reports the original error. A Run that is
   * already paused has saved that its Turn was stopped while it started, which is not a failure.
   */
  async abandon(workItemId: string, runId: string, reason: unknown): Promise<void> {
    try {
      const message = userMessage(reason, 'The agent could not start. Check its provider.')
      await this.fail(workItemId, runId, message, (run) => run.status !== 'paused')
    } catch (error) {
      // The next start of the application marks the Run as interrupted.
      reportUnexpectedError(error)
    } finally {
      this.release(runId)
    }
  }

  /** Ends a Run that the user stopped before its first Turn, which is not a failure. */
  async cancel(workItemId: string, runId: string): Promise<void> {
    try {
      await this.store.updateItem(workItemId, (item) =>
        changeRun(item, runId, (run) =>
          run.finishedAt
            ? run
            : { ...run, status: 'cancelled', finishedAt: new Date().toISOString() }
        )
      )
    } finally {
      this.release(runId)
    }
  }

  /** Copies the state of a Turn to its Run. */
  async update(conversation: Conversation): Promise<void> {
    const turn = conversation.turns.at(-1)
    const { workItemId } = conversation
    if (!workItemId || !turn?.runId) return
    const runId = turn.runId
    const item = (await this.store.state()).workItems.find(({ id }) => id === workItemId)
    const run = item?.[runCollection(item, runId)].find(({ id }) => id === runId)
    if (!run || run.finishedAt) return
    const failed = turn.status === 'failed'
    const status = runStatusAfter(turn)
    const events = this.takeUnrecordedFailures(conversation, runId)
    if (failed) events.push(runFailure(runId, turn.error ?? 'Agent Runtime Turn failed.'))
    if (!isConversationTurnActive(turn)) this.settle(turn, runId)
    if (!events.length && run.status === status && run.turnId === turn.id) return
    await this.store.updateItem(workItemId, (item) =>
      changeRun(appendToTimeline(item, ...events), runId, (saved) => ({
        ...saved,
        turnId: turn.id,
        status,
        finishedAt: failed ? (saved.finishedAt ?? new Date().toISOString()) : null
      }))
    )
  }

  /** Fails the Runs that were working when the application closed. */
  async recoverInterrupted(interruptedRunIds: ReadonlySet<string>): Promise<void> {
    const finishedAt = new Date().toISOString()
    await this.store.update((state) => {
      let changed = false
      const workItems = state.workItems.map((item) => {
        const recovered = recoverInterruptedWorkItem(item, interruptedRunIds, finishedAt)
        if (recovered !== item) changed = true
        return recovered
      })
      return changed ? { ...state, workItems } : state
    })
  }

  private async fail(
    workItemId: string,
    runId: string,
    message: string,
    applies: (run: Run) => boolean = () => true
  ): Promise<void> {
    await this.store.updateItem(workItemId, (item) => {
      const run = item[runCollection(item, runId)].find(({ id }) => id === runId)
      if (!run || run.finishedAt || !applies(run)) return item
      return changeRun(appendToTimeline(item, runFailure(runId, message)), runId, (saved) => ({
        ...saved,
        status: 'failed',
        finishedAt: new Date().toISOString()
      }))
    })
  }

  private async expire(session: RunSession, workItemId: string, runId: string): Promise<void> {
    const message = 'Run exceeded its wall-clock limit.'
    try {
      if (session.active) await session.stop('timeLimit', message)
      else {
        await this.fail(workItemId, runId, message)
        await this.hooks.changed(workItemId)
      }
    } finally {
      this.release(runId)
    }
  }

  private settle(turn: ConversationTurn, runId: string): void {
    if (this.settledTurns.has(turn.id)) return
    this.settledTurns.add(turn.id)
    this.release(runId)
  }

  /** Returns each problem reported by the agent once. */
  private takeUnrecordedFailures(
    conversation: Conversation,
    runId: string
  ): WorkItemTimelineEntryInput[] {
    return conversation.turns
      .filter((turn) => turn.runId === runId)
      .flatMap(({ activities }) => activities)
      .filter(({ type, id }) => type === 'failure' && !this.recordedFailures.has(id))
      .map((activity) => {
        this.recordedFailures.add(activity.id)
        return {
          agentRunId: runId,
          type: activity.status === 'failed' ? 'implementation_error' : 'implementation_warning',
          description: 'The agent reported a problem.',
          payload: { message: activity.detail || activity.title, terminal: false }
        }
      })
  }
}

/** Fails any Runs on one Work Item that were working when the application closed. */
export function recoverInterruptedWorkItem(
  item: WorkItemData,
  interruptedRunIds: ReadonlySet<string>,
  finishedAt = new Date().toISOString()
): WorkItemData {
  const wasInterrupted = (run: Run): boolean =>
    run.status === 'starting' || (run.status === 'active' && interruptedRunIds.has(run.id))
  const interrupted = [...item.implementationRuns, ...item.reviewRuns].filter(wasInterrupted)
  if (!interrupted.length) return item

  const recover = (run: Run): Run =>
    wasInterrupted(run) ? { ...run, status: 'failed', finishedAt } : run
  return appendToTimeline(
    {
      ...item,
      reviewRuns: item.reviewRuns.map(recover),
      implementationRuns: item.implementationRuns.map(recover)
    },
    ...interrupted.map((run): WorkItemTimelineEntryInput => ({
      agentRunId: run.id,
      type: 'implementation_error',
      description: 'Run failed after application restart.',
      payload: {
        message: 'Run interrupted by application restart.',
        terminal: true
      }
    }))
  )
}

/** A Run that may write to the Work Item Workspace without asking. */
export function newRun(
  id: string,
  target: ConversationModelTarget,
  details: Pick<Run, 'executionInput' | 'method'> = {}
): Run {
  return {
    id,
    ...details,
    profile: {
      target,
      accessScope: 'workspace-write',
      interactionMode: 'autonomous',
      executionLimits: { wallClockMinutes: 90 }
    },
    status: 'starting',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    turnId: null,
    actionLedger: [],
    stageResult: null
  }
}

export function appendToTimeline(
  item: WorkItemData,
  ...entries: WorkItemTimelineEntryInput[]
): WorkItemData {
  return appendToTimelineAt(item, new Date().toISOString(), ...entries)
}

export function appendToTimelineAt(
  item: WorkItemData,
  timestamp: string,
  ...entries: WorkItemTimelineEntryInput[]
): WorkItemData {
  return {
    ...item,
    timeline: [
      ...item.timeline,
      ...entries.map((entry) => createWorkItemTimelineEntry(entry, timestamp))
    ]
  }
}

/** The status of an unfinished Run whose latest Turn is this one. */
export function runStatusAfter({
  status
}: Pick<ConversationTurn, 'status'>): 'failed' | 'paused' | 'active' {
  return status === 'failed' ? 'failed' : status === 'interrupted' ? 'paused' : 'active'
}

export function changeRun(
  item: WorkItemData,
  runId: string,
  change: (run: Run) => Run
): WorkItemData {
  const collection = runCollection(item, runId)
  return {
    ...item,
    [collection]: item[collection].map((run) => (run.id === runId ? change(run) : run))
  }
}

function runCollection(item: WorkItemData, runId: string): RunCollection {
  return item.reviewRuns.some(({ id }) => id === runId) ? 'reviewRuns' : 'implementationRuns'
}

function runFailure(runId: string, message: string): WorkItemTimelineEntryInput {
  return {
    agentRunId: runId,
    type: 'implementation_error',
    description: 'Run failed.',
    payload: { message, terminal: true }
  }
}
