import type { RuntimeConversation } from '../conversations/RuntimeConversation.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** One generation for an Idea, from reading its discussion until the result is saved. */
export class ActiveGeneration {
  readonly ideaId: string
  /** The agent that works now; staged generation replaces it for every step. */
  generator?: RuntimeConversation
  private cancelled = false

  constructor(ideaId: string) {
    this.ideaId = ideaId
  }

  assertActive(): void {
    if (this.cancelled) throw new UserFacingError('Idea generation was cancelled.')
  }

  async cancel(): Promise<void> {
    this.cancelled = true
    await this.generator?.stop('user', 'Idea generation was cancelled.')
  }

  async codexExited(): Promise<void> {
    if (!this.generator?.lostCodex) return
    this.cancelled = true
    await this.generator.processStopped()
  }
}
