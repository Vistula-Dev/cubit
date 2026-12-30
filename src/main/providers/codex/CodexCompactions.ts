import {
  compactionUpdated,
  type CompactionOutcome,
  type CompactionTrigger,
  type CompactionUpdated
} from '../threadContext.ts'
import type { CodexContextMessage } from './codexContext.ts'

interface RunningCompaction {
  /** Known once Codex started the Turn in which it compacts. */
  turnId?: string
  /** Set once the compaction is cancelled. Ends it if Codex does not. */
  cancelTimer?: ReturnType<typeof setTimeout>
  /** Whether the item that stands for the compaction has started or completed. */
  item?: 'started' | 'completed'
  /** Missing when Codex compacts by itself. */
  requested?: { ended: Promise<CompactionOutcome>; settle: (outcome: CompactionOutcome) => void }
}

interface CodexCompactionsOptions {
  report: (update: CompactionUpdated) => void
  interrupt: (threadId: string, turnId: string) => void
}

const cancelTimeoutMs = 5000

/** Follows the compactions of one Codex process, which run as a Turn or as a part of one. */
export class CodexCompactions {
  private readonly running = new Map<string, RunningCompaction>()
  private readonly options: CodexCompactionsOptions

  constructor(options: CodexCompactionsOptions) {
    this.options = options
  }

  /** The end of the compaction that Cubit asked for, if Codex is not done with it. */
  ended(threadId: string): Promise<CompactionOutcome> | undefined {
    return this.running.get(threadId)?.requested?.ended
  }

  /** Expects the compaction that is about to be requested. */
  expect(threadId: string): Promise<CompactionOutcome> {
    let settle!: (outcome: CompactionOutcome) => void
    const ended = new Promise<CompactionOutcome>((resolve) => (settle = resolve))
    this.running.set(threadId, { requested: { ended, settle } })
    return ended
  }

  cancel(threadId: string): void {
    const compaction = this.running.get(threadId)
    if (!compaction || compaction.cancelTimer) return
    compaction.cancelTimer = setTimeout(
      () => this.finish(threadId, { status: 'cancelled' }),
      cancelTimeoutMs
    )
    if (compaction.turnId) this.options.interrupt(threadId, compaction.turnId)
  }

  receive({ method, params }: CodexContextMessage): void {
    const { threadId } = params
    const compaction = this.running.get(threadId)
    switch (method) {
      case 'turn/started':
        if (!compaction) return
        compaction.turnId = params.turn.id
        if (compaction.cancelTimer) this.options.interrupt(threadId, params.turn.id)
        return
      case 'item/started':
        this.running.set(threadId, { ...compaction, item: 'started' })
        return this.options.report(
          compactionUpdated(threadId, this.trigger(threadId), { status: 'started' })
        )
      case 'item/completed':
        if (compaction?.requested) compaction.item = 'completed'
        else this.finish(threadId, { status: 'completed' })
        return
      case 'turn/completed': {
        const { status, error } = params.turn
        // Codex can compact and be interrupted after that.
        if (compaction?.item === 'completed') return this.finish(threadId, { status: 'completed' })
        if (status === 'interrupted') return this.finish(threadId, { status: 'cancelled' })
        return this.finish(threadId, {
          status: 'failed',
          message: error?.message || 'Codex did not compact the Thread.'
        })
      }
    }
  }

  finish(threadId: string, outcome: CompactionOutcome): void {
    const compaction = this.running.get(threadId)
    if (!compaction) return
    clearTimeout(compaction.cancelTimer)
    if (compaction.item && outcome.status !== 'unsupported')
      this.options.report(
        compactionUpdated(threadId, this.trigger(threadId), {
          status: outcome.status,
          message: outcome.message
        })
      )
    this.running.delete(threadId)
    compaction.requested?.settle(outcome)
  }

  /** Ends every compaction, because the process is gone. */
  exited(): void {
    for (const threadId of [...this.running.keys()])
      this.finish(threadId, { status: 'failed', message: 'Codex exited during the compaction.' })
  }

  private trigger(threadId: string): CompactionTrigger {
    return this.running.get(threadId)?.requested ? 'manual' : 'automatic'
  }
}
