import { UserFacingError } from './UserFacingError.ts'
import { defaultSettings } from '../shared/settings.ts'

/** Thrown when every configured Run slot is occupied by other work. */
export class RunCapacityError extends UserFacingError {}

/** Application-wide capacity for Work Item Runs. */
export class AgentRunSlot {
  private readonly runIds = new Set<string>()
  private readonly limit: () => number
  private closed = false

  constructor(limit: () => number = () => defaultSettings['agents.maxConcurrentRuns']) {
    this.limit = limit
  }

  get active(): boolean {
    return this.runIds.size > 0
  }

  claim(runId: string): void {
    if (this.closed) throw new UserFacingError('Cannot start an Agent Run while Cubit is closing.')
    if (this.runIds.has(runId)) throw new UserFacingError('This Agent Run is already active.')
    if (this.runIds.size >= this.limit())
      throw new RunCapacityError('The concurrent Agent Run limit has been reached.')
    this.runIds.add(runId)
  }

  release(runId: string): void {
    this.runIds.delete(runId)
  }

  /** Refuses new Runs while the application shuts down. */
  close(): void {
    this.closed = true
  }
}
