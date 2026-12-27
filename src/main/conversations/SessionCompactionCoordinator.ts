import { cubitMethodInstructions } from '../../shared/skillMethods.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type {
  CompactionOutcome,
  CompactionUpdated,
  ThreadContext,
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
  owned: boolean
  settled: PromiseWithResolvers<NativeCompactionWaitResult>
}

export class SessionCompactionCoordinator {
  private readonly waitMs: number
  private sEpoch = 0
  private cEpoch = 0
  private active?: InProgressCompaction
  private manual = false
  private prevInstr?: { threadId: string; text: string }

  constructor(compactionWaitTimeoutMs = 30_000) {
    this.waitMs = compactionWaitTimeoutMs
  }

  get sessionEpoch(): number {
    return this.sEpoch
  }

  get compactionEpoch(): number {
    return this.cEpoch
  }

  isNativeCompacting(threadId: string | null): boolean {
    return !!threadId && this.active?.threadId === threadId && !this.active.owned
  }

  observeCompaction(update: CompactionUpdated, expectedThreadId: string | null): boolean {
    const { threadId, trigger, status } = update.params
    if (!expectedThreadId || threadId !== expectedThreadId) return false
    this.cEpoch++
    if (status === 'started') {
      if (this.active?.threadId !== threadId) {
        this.resolveActive('session_replaced')
        this.active = {
          threadId,
          owned: this.manual && trigger === 'manual',
          settled: Promise.withResolvers<NativeCompactionWaitResult>()
        }
      }
      return true
    }
    this.prevInstr = undefined
    if (this.active?.threadId === threadId) this.resolveActive(status)
    return true
  }

  async waitForNative(
    threadId: string,
    signal: AbortSignal,
    timeoutMs = this.waitMs
  ): Promise<NativeCompactionWaitResult> {
    if (signal.aborted) throw new UserFacingError('Conversation Turn was cancelled.')
    const active = this.active
    if (!active || active.threadId !== threadId || active.owned) return 'idle'
    let timer: ReturnType<typeof setTimeout> | undefined
    return await new Promise<NativeCompactionWaitResult>((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        done()
        reject(new UserFacingError('Conversation Turn was cancelled.'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      timer = setTimeout(() => {
        done()
        if (this.active === active) {
          this.cEpoch++
          this.active = undefined
          active.settled.resolve('timed_out')
        }
        resolve('timed_out')
      }, timeoutMs)
      void active.settled.promise.then((res) => {
        done()
        resolve(res)
      })
    })
  }

  async readContext(
    process: AgentRuntimeProcess,
    req: ThreadContextRequest,
    signal: AbortSignal
  ): Promise<ThreadContext | null> {
    if (typeof process.readContext !== 'function') return null
    try {
      return await process.readContext(req, signal)
    } catch (error) {
      if (signal.aborted) throw error
      return null
    }
  }

  async compact(
    process: AgentRuntimeProcess,
    req: ThreadContextRequest,
    signal: AbortSignal
  ): Promise<CompactionOutcome> {
    if (signal.aborted) return { status: 'cancelled' }
    if (typeof process.compactThread !== 'function') return { status: 'unsupported' }
    this.manual = true
    this.cEpoch++
    try {
      const res = await process.compactThread(req, signal)
      if (res.status === 'completed') this.prevInstr = undefined
      return res
    } catch (error) {
      return signal.aborted
        ? { status: 'cancelled' }
        : {
            status: 'failed',
            message: error instanceof Error && error.message ? error.message : 'Compaction failed.'
          }
    } finally {
      this.manual = false
      this.cEpoch++
      if (this.active?.threadId === req.threadId && this.active.owned)
        this.resolveActive('completed')
    }
  }

  pendingInstructions(
    threadId: string | null,
    developerInstructions: string | undefined,
    existing: boolean
  ): string {
    const custom = developerInstructions ?? ''
    if (!existing) return [custom, cubitMethodInstructions].filter(Boolean).join('\n\n')
    if (!custom) return ''
    if (this.prevInstr?.threadId === threadId) {
      if (this.prevInstr.text === custom) return ''
      if (custom.startsWith(this.prevInstr.text)) return custom.slice(this.prevInstr.text.length)
    }
    return custom
  }

  noteInstructions(threadId: string, developerInstructions: string | undefined): void {
    this.prevInstr = { threadId, text: developerInstructions ?? '' }
  }

  invalidatePrepared(): void {
    this.sEpoch++
    this.prevInstr = undefined
  }

  resetSession(): void {
    this.sEpoch++
    this.prevInstr = undefined
    this.resolveActive('session_replaced')
  }

  processStopped(): void {
    this.cEpoch++
    this.resolveActive('process_stopped')
  }

  dispose(): void {
    this.resetSession()
  }

  private resolveActive(res: NativeCompactionWaitResult): void {
    const cur = this.active
    if (!cur) return
    this.active = undefined
    cur.settled.resolve(res)
  }
}
