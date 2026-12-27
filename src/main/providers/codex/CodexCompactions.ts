import type { CodexContextMessage } from './codexContext.ts'
import type { CompactionOutcome, CompactionUpdated } from '../threadContext.ts'

interface RunningCompaction {
  /** Known once Codex started the Turn in which it compacts. */
  turnId?: string
  cancelled?: boolean
  /** Whether the item that stands for the compaction has started or completed. */
  item?: 'started' | 'completed'
  /** Missing when Codex compacts by itself. */
  settle?: (outcome: CompactionOutcome) => void
}

interface CodexCompactionsOptions {
  report: (update: CompactionUpdated) => void
  interrupt: (threadId: string, turnId: string) => void
}

/** Follows the compactions of one Codex process, which run as a Turn or as a part of one. */
export class CodexCompactions {
  private readonly running = new Map<string, RunningCompaction>()
  private readonly options: CodexCompactionsOptions

  constructor(options: CodexCompactionsOptions) {
    this.options = options
  }

  /** Whether Cubit asked to compact the Thread and Codex is not done. */
  requested(threadId: string): boolean {
    return !!this.running.get(threadId)?.settle
  }

  /** Expects the compaction that is about to be requested. */
  expect(threadId: string): Promise<CompactionOutcome> {
    return new Promise((settle) => this.running.set(threadId, { settle }))
  }

  cancel(threadId: string): void {
    const compaction = this.running.get(threadId)
    if (!compaction || compaction.cancelled) return
    compaction.cancelled = true
    if (compaction.turnId) this.options.interrupt(threadId, compaction.turnId)
  }

  receive({ method, params }: CodexContextMessage): void {
    const { threadId } = params
    const compaction = this.running.get(threadId)
    switch (method) {
      case 'turn/started':
        if (!compaction) return
        compaction.turnId = params.turn.id
        if (compaction.cancelled) this.options.interrupt(threadId, params.turn.id)
        return
      case 'item/started':
        this.running.set(threadId, { ...compaction, item: 'started' })
        return this.report(threadId, 'started')
      case 'item/completed':
        if (compaction?.settle) compaction.item = 'completed'
        else this.finish(threadId, { status: 'completed' })
        return
      case 'turn/completed': {
        const { status, error } = params.turn
        if (status === 'interrupted') return this.finish(threadId, { status: 'cancelled' })
        if (status === 'completed' && compaction?.item === 'completed')
          return this.finish(threadId, { status: 'completed' })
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
    if (compaction.item && outcome.status !== 'unsupported')
      this.report(threadId, outcome.status, 'message' in outcome ? outcome.message : undefined)
    this.running.delete(threadId)
    compaction.settle?.(outcome)
  }

  /** Ends every compaction, because the process is gone. */
  exited(): void {
    for (const threadId of [...this.running.keys()])
      this.finish(threadId, { status: 'failed', message: 'Codex exited during the compaction.' })
  }

  private report(
    threadId: string,
    status: CompactionUpdated['params']['status'],
    message?: string
  ): void {
    this.options.report({
      method: 'thread/compaction/updated',
      params: {
        threadId,
        trigger: this.requested(threadId) ? 'manual' : 'automatic',
        status,
        ...(message ? { message: message.slice(0, 10_000) } : {})
      }
    })
  }
}
