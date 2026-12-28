import { runLimitMessage, type ActiveWork, type ActiveWorkNames } from '../shared/activeWork.ts'
import { defaultSettings } from '../shared/settings.ts'
import { RunLimitError, UserFacingError } from './UserFacingError.ts'

/** What a Run is doing, without what its place already knows. */
export type RunWork = Omit<ActiveWork, 'id' | 'usesRunPlace' | 'startedAt'>

interface RunPlace {
  startedAt: string
  read: () => RunWork
}

/**
 * A place is claimed before its Run is saved, so there is nothing to name until it is described. The
 * activity is that of the only start that stays here for long, which creates a worktree first.
 */
const startingRun: RunWork = {
  activity: 'implementing',
  waiting: false,
  projectId: null,
  workItemId: null,
  ideaId: null,
  conversationId: null,
  providerId: null,
  sessionId: null
}

/** Application-wide capacity for Work Item Runs. */
export class AgentRunSlot {
  private readonly places = new Map<string, RunPlace>()
  private readonly limit: () => number
  private readonly names: ActiveWorkNames
  /** Runs after a place was taken, described or given up. */
  private readonly changed: () => void
  private closed = false

  constructor(
    limit: () => number = () => defaultSettings['agents.maxConcurrentRuns'],
    names: ActiveWorkNames = { project: () => undefined, workItem: () => undefined },
    changed: () => void = () => {}
  ) {
    this.limit = limit
    this.names = names
    this.changed = changed
  }

  get active(): boolean {
    return this.places.size > 0
  }

  claim(runId: string): void {
    if (this.closed) throw new UserFacingError('Cannot start an Agent Run while Cubit is closing.')
    if (this.places.has(runId)) throw new UserFacingError('This Agent Run is already active.')
    if (this.places.size >= this.limit())
      throw new RunLimitError(runLimitMessage(this.activeWork(), this.names, Date.now()))
    this.places.set(runId, { startedAt: new Date().toISOString(), read: () => startingRun })
    this.changed()
  }

  /** Says what a Run is doing from now on. `read` is called again for every list of active work. */
  describe(runId: string, read: () => RunWork): void {
    const place = this.places.get(runId)
    if (!place) return
    place.read = read
    this.changed()
  }

  release(runId: string): void {
    if (this.places.delete(runId)) this.changed()
  }

  activeWork(): ActiveWork[] {
    return [...this.places].map(([id, { startedAt, read }]) => ({
      ...read(),
      id,
      usesRunPlace: true,
      startedAt
    }))
  }

  /** Refuses new Runs while the application shuts down. */
  close(): void {
    this.closed = true
  }
}
