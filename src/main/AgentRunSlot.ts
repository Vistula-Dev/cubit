import { UserFacingError } from './UserFacingError.ts'

/** The one Agent Run the application allows at a time. */
export class AgentRunSlot {
  private runId: string | undefined
  private closed = false

  get active(): boolean {
    return this.runId !== undefined
  }

  claim(runId: string): void {
    if (this.closed || this.active) throw new UserFacingError('An Agent Run is already active.')
    this.runId = runId
  }

  release(runId: string): void {
    if (this.runId === runId) this.runId = undefined
  }

  /** Refuses new Runs while the application shuts down. */
  close(): void {
    this.closed = true
  }
}
