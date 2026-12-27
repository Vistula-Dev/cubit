import { cubitMethodInstructions } from '../../shared/skillMethods.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type {
  CompactionOutcome,
  CompactionUpdated,
  ThreadContextRequest
} from '../providers/threadContext.ts'
import { UserFacingError } from '../UserFacingError.ts'

export type NativeCompactionWaitResult =
  | 'idle'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'process_stopped'
  | 'session_replaced'

interface InProgressCompaction {
  threadId: string
  trigger: CompactionUpdated['params']['trigger']
  ownedByCubit: boolean
  settled: PromiseWithResolvers<NativeCompactionWaitResult>
}

interface SentInstructionsState {
  threadId: string
  developerInstructions: string
}

const defaultCompactionWaitTimeoutMs = 30_000

/**
 * Tracks per-session compaction lifecycle, observed native compaction work, stale-result epochs,
 * and previously sent developer instructions for one `RuntimeConversation`.
 */
export class SessionCompactionCoordinator {
  private readonly defaultWaitTimeoutMs: number
  private currentSessionEpoch = 0
  private currentCompactionEpoch = 0
  private inProgress?: InProgressCompaction
  private manualCompactionInFlight = false
  private lastInstructions?: SentInstructionsState

  constructor(compactionWaitTimeoutMs = defaultCompactionWaitTimeoutMs) {
    this.defaultWaitTimeoutMs = compactionWaitTimeoutMs
  }

  /** Bumped whenever the thread, process, or provider target changes so stale prep is discarded. */
  get sessionEpoch(): number {
    return this.currentSessionEpoch
  }

  /** Bumped whenever any compaction starts or finishes on this session. */
  get compactionEpoch(): number {
    return this.currentCompactionEpoch
  }

  /** Whether native compaction is currently observed in progress for the given thread. */
  isNativeCompactionInProgress(threadId: string | null): boolean {
    return (
      !!threadId &&
      !!this.inProgress &&
      this.inProgress.threadId === threadId &&
      !this.inProgress.ownedByCubit
    )
  }

  /** Observes a `thread/compaction/updated` event for this Conversation's current thread. */
  observeCompaction(update: CompactionUpdated, expectedThreadId: string | null): boolean {
    const { threadId, trigger, status } = update.params
    if (!expectedThreadId || threadId !== expectedThreadId) return false
    this.currentCompactionEpoch++
    if (status === 'started') {
      if (!this.inProgress || this.inProgress.threadId !== threadId) {
        this.resolveInProgress('session_replaced')
        this.inProgress = {
          threadId,
          trigger,
          ownedByCubit: this.manualCompactionInFlight && trigger === 'manual',
          settled: Promise.withResolvers<NativeCompactionWaitResult>()
        }
      }
      return true
    }
    this.lastInstructions = undefined
    if (this.inProgress?.threadId === threadId) {
      this.resolveInProgress(status)
    }
    return true
  }

  /**
   * Holds a Turn dispatch until an observed in-progress native compaction completes, fails,
   * cancels, or hits the missed-event timeout. Rejects immediately if `signal` aborts.
   */
  async waitForNativeCompaction(
    threadId: string,
    signal: AbortSignal,
    timeoutMs = this.defaultWaitTimeoutMs
  ): Promise<NativeCompactionWaitResult> {
    if (signal.aborted) throw new UserFacingError('Conversation Turn was cancelled.')
    const active = this.inProgress
    if (!active || active.threadId !== threadId || active.ownedByCubit) return 'idle'

    let timer: ReturnType<typeof setTimeout> | undefined
    const outcome = await new Promise<NativeCompactionWaitResult>((resolve, reject) => {
      const cleanup = (): void => {
        if (timer) clearTimeout(timer)
        timer = undefined
        signal.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        cleanup()
        reject(new UserFacingError('Conversation Turn was cancelled.'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      timer = setTimeout(() => {
        cleanup()
        if (this.inProgress === active) {
          this.currentCompactionEpoch++
          this.inProgress = undefined
          active.settled.resolve('timed_out')
        }
        resolve('timed_out')
      }, timeoutMs)
      timer.unref()
      void active.settled.promise.then((result) => {
        cleanup()
        resolve(result)
      })
    })
    return outcome
  }

  /**
   * Runs Cubit-requested native manual compaction via `compactThread`, coordinating with observed
   * events so a missed terminal event never leaves the session stuck.
   */
  async runManualCompaction(
    process: AgentRuntimeProcess,
    request: ThreadContextRequest,
    signal: AbortSignal
  ): Promise<CompactionOutcome> {
    if (signal.aborted) return { status: 'cancelled' }
    if (typeof process.compactThread !== 'function') return { status: 'unsupported' }
    this.manualCompactionInFlight = true
    this.currentCompactionEpoch++
    try {
      const outcome = await process.compactThread(request, signal)
      if (outcome.status === 'completed') {
        this.lastInstructions = undefined
      }
      return outcome
    } catch (error) {
      if (signal.aborted) return { status: 'cancelled' }
      return {
        status: 'failed',
        message: error instanceof Error && error.message ? error.message : 'Compaction failed.'
      }
    } finally {
      this.manualCompactionInFlight = false
      this.currentCompactionEpoch++
      if (this.inProgress?.threadId === request.threadId && this.inProgress.ownedByCubit) {
        this.resolveInProgress('completed')
      }
    }
  }

  /**
   * Computes the instruction text that is NOT already accounted for in `used` tokens on this
   * thread. A fresh session includes both custom and Cubit method instructions; a resumed session
   * only counts developer instructions that are new or grew since the previous Turn on this thread.
   */
  incrementalInstructions(
    threadId: string | null,
    developerInstructions: string | undefined,
    hasExistingSession: boolean
  ): string {
    const custom = developerInstructions ?? ''
    if (!hasExistingSession) {
      return [custom, cubitMethodInstructions].filter(Boolean).join('\n\n')
    }
    if (!custom) return ''
    if (this.lastInstructions && this.lastInstructions.threadId === threadId) {
      if (this.lastInstructions.developerInstructions === custom) return ''
      const deltaChars = custom.length - this.lastInstructions.developerInstructions.length
      if (deltaChars > 0 && custom.startsWith(this.lastInstructions.developerInstructions)) {
        return custom.slice(this.lastInstructions.developerInstructions.length)
      }
    }
    return custom
  }

  recordSentInstructions(threadId: string, developerInstructions: string | undefined): void {
    this.lastInstructions = {
      threadId,
      developerInstructions: developerInstructions ?? ''
    }
  }

  /** Invalidates prepared context snapshots without cancelling in-progress compaction on the same thread. */
  invalidatePrepared(): void {
    this.currentSessionEpoch++
    this.lastInstructions = undefined
  }

  /** Invalidates all prepared context and in-progress compaction tracking after session change. */
  resetSession(): void {
    this.currentSessionEpoch++
    this.lastInstructions = undefined
    this.resolveInProgress('session_replaced')
  }

  /** Unblocks any waiting sends when the underlying runtime process exits. */
  processStopped(): void {
    this.currentCompactionEpoch++
    this.resolveInProgress('process_stopped')
  }

  dispose(): void {
    this.resetSession()
  }

  private resolveInProgress(result: NativeCompactionWaitResult): void {
    const active = this.inProgress
    if (!active) return
    this.inProgress = undefined
    active.settled.resolve(result)
  }
}
