interface ContextMeasurement {
  maximum?: number
  used?: number
}

interface TrackedThread extends ContextMeasurement {
  /** The model with which the sizes were measured. */
  measuredModel?: string
  /** Whether the session offers a command that compacts it. */
  offersCompaction?: boolean
}

/** The latest context sizes that a runtime reported, each valid for one session and model. */
export class ContextMeasurements {
  private readonly threads = new Map<string, TrackedThread>()

  /** Starts a session afresh, so that nothing measured in an earlier one remains. */
  open(threadId: string, model?: string): void {
    // A runtime can announce its commands before it answers with the new session.
    this.threads.set(threadId, {
      measuredModel: model,
      offersCompaction: this.offersCompaction(threadId)
    })
  }

  /** Selects the model of the next Turn and drops what was measured with another one. */
  selectModel(threadId: string, model: string | undefined): void {
    if (model && this.threads.get(threadId)?.measuredModel !== model) this.open(threadId, model)
  }

  report(threadId: string, report: Omit<TrackedThread, 'measuredModel'>): void {
    this.threads.set(threadId, { ...this.threads.get(threadId), ...report })
  }

  read(threadId: string, model?: string): ContextMeasurement {
    const thread = this.threads.get(threadId)
    return !thread || (model && thread.measuredModel !== model) ? {} : thread
  }

  offersCompaction(threadId: string): boolean {
    return this.threads.get(threadId)?.offersCompaction ?? false
  }

  close(threadId: string): void {
    this.threads.delete(threadId)
  }
}
