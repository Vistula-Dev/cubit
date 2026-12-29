import type { RuntimeSupport } from './threadContext.ts'

interface ContextMeasurement {
  maximum?: number
  used?: number
}

interface TrackedThread extends ContextMeasurement {
  /** The model with which the sizes were measured. */
  measuredModel?: string
  /** Whether the session explicitly announced a command that compacts it. */
  compactionCommand?: boolean
}

/** The latest context sizes that a runtime reported, each valid for one session and model. */
export class ContextMeasurements {
  private readonly threads = new Map<string, TrackedThread>()

  /** Starts a session afresh, so that nothing measured in an earlier one remains. */
  open(threadId: string, model?: string): void {
    // A runtime can announce its commands before it answers with the new session.
    const existing = this.threads.get(threadId)
    this.threads.set(threadId, {
      measuredModel: model,
      ...(existing?.compactionCommand === undefined
        ? {}
        : { compactionCommand: existing.compactionCommand })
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
    if (!thread || (model && thread.measuredModel !== model)) return {}
    return {
      ...(thread.maximum === undefined ? {} : { maximum: thread.maximum }),
      ...(thread.used === undefined ? {} : { used: thread.used })
    }
  }

  compactionCommand(threadId: string): RuntimeSupport {
    const announced = this.threads.get(threadId)?.compactionCommand
    return announced === undefined ? 'unknown' : announced ? 'supported' : 'unsupported'
  }

  close(threadId: string): void {
    this.threads.delete(threadId)
  }

  clear(): void {
    this.threads.clear()
  }
}
