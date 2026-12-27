import { UserFacingError, userMessage } from '../UserFacingError.ts'
import type {
  AgentRuntimeProcess,
  OpenedThread,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from './AgentRuntimeProcess.ts'
import type { EmittedRuntimeMessage, RuntimeSkill } from './runtimeMessages.ts'
import type {
  CompactionOutcome,
  CompactionUpdated,
  RuntimeSupport,
  ThreadContext,
  ThreadContextRequest
} from './threadContext.ts'
import { ThreadContexts } from './ThreadContexts.ts'

type CompactionStatus = CompactionUpdated['params']['status']
type FinishedTurn = Extract<EmittedRuntimeMessage, { method: 'turn/completed' }>['params']['turn']

/** The part that runtimes share which translate their own protocol for Cubit. */
export abstract class RuntimeAdapter implements AgentRuntimeProcess {
  protected stopped = false
  protected readonly contexts = new ThreadContexts()
  private readonly listeners = new Set<RuntimeMessageListener>()
  /** The compactions that Cubit asked for, with the end that the runtime reported, if any. */
  private readonly compactions = new Map<string, CompactionOutcome | null>()

  abstract readonly running: boolean
  onBusyChanged?: () => void
  abstract readonly busy: boolean
  abstract openThread(request: OpenThreadRequest, signal?: AbortSignal): Promise<OpenedThread>
  abstract startTurn(request: StartTurnRequest, signal?: AbortSignal): Promise<StartedTurn>
  abstract interruptTurn(threadId: string, turnId: string): Promise<void>
  abstract closeThread(threadId: string): Promise<void>
  abstract readContext(request: ThreadContextRequest, signal?: AbortSignal): Promise<ThreadContext>
  protected abstract manualCompaction(threadId: string): RuntimeSupport
  abstract listSkills(cwd: string): Promise<RuntimeSkill[]>
  abstract approve(id: number | string): void
  abstract decline(id: number | string): void
  abstract stop(): Promise<void>

  onMessage(listener: RuntimeMessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  // Adapted runtimes start agents through a tool of their own.
  async supportsDelegation(): Promise<boolean> {
    return true
  }

  // Adapted runtimes offer no channel for the forms of MCP servers, so none is ever pending.
  declineElicitation(): void {
    return
  }

  /** Adapted runtimes compact through their own `/compact` command, which runs as a Turn. */
  async compactThread(
    request: ThreadContextRequest,
    signal?: AbortSignal
  ): Promise<CompactionOutcome> {
    const { threadId } = request
    if (signal?.aborted) return { status: 'cancelled' }
    if (this.manualCompaction(threadId) !== 'supported') return { status: 'unsupported' }
    if (this.compactions.has(threadId))
      return { status: 'failed', message: 'The Thread is already being compacted.' }
    this.compactions.set(threadId, null)
    let finish!: (turn: FinishedTurn) => void
    const finished = new Promise<FinishedTurn>((resolve) => (finish = resolve))
    const unsubscribe = this.onMessage((value) => {
      const message = value as EmittedRuntimeMessage
      if (message.method === 'turn/completed' && message.params.threadId === threadId)
        finish(message.params.turn)
    })
    let cancel: (() => void) | undefined
    let outcome: CompactionOutcome
    try {
      const { id } = await this.startTurn(
        { ...request, input: [{ type: 'text', text: '/compact' }] },
        signal
      )
      this.emitCompaction(threadId, 'manual', 'started')
      // A provider that stops ends the Turn itself.
      cancel = () => void this.interruptTurn(threadId, id).catch(() => undefined)
      if (signal?.aborted) cancel()
      else signal?.addEventListener('abort', cancel, { once: true })
      outcome = this.compactionOutcome(await finished, this.compactions.get(threadId) ?? null)
      if (outcome.status !== 'unsupported')
        this.emitCompaction(
          threadId,
          'manual',
          outcome.status,
          'message' in outcome ? outcome.message : undefined
        )
    } catch (error) {
      outcome = signal?.aborted
        ? { status: 'cancelled' }
        : { status: 'failed', message: userMessage(error, 'The Thread could not be compacted.') }
    } finally {
      if (cancel) signal?.removeEventListener('abort', cancel)
      unsubscribe()
      this.compactions.delete(threadId)
      // What was reported meanwhile is the size of the summary request, not of the new context.
      this.contexts.report(threadId, { used: undefined })
    }
    return outcome
  }

  protected compactionOutcome(
    { status, error }: FinishedTurn,
    reported: CompactionOutcome | null
  ): CompactionOutcome {
    if (status === 'interrupted') return { status: 'cancelled' }
    if (status === 'failed')
      return { status, message: error?.message || 'The Thread could not be compacted.' }
    return reported ?? { status: 'completed' }
  }

  /** Takes note of a compaction that the runtime tells about during a Turn. */
  protected reportCompaction(threadId: string, status: CompactionStatus, message?: string): void {
    if (!this.compactions.has(threadId))
      return this.emitCompaction(threadId, 'automatic', status, message)
    if (status === 'started') return
    this.compactions.set(
      threadId,
      status === 'failed'
        ? { status, message: message || 'The Thread could not be compacted.' }
        : { status }
    )
  }

  private emitCompaction(
    threadId: string,
    trigger: CompactionUpdated['params']['trigger'],
    status: CompactionStatus,
    message?: string
  ): void {
    this.emit({
      method: 'thread/compaction/updated',
      params: { threadId, trigger, status, ...(message ? { message } : {}) }
    })
  }

  protected assertUsable(signal?: AbortSignal): void {
    if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
    if (this.stopped) throw new UserFacingError('Provider is stopped.')
  }

  /** Sends a message to every listener and returns whether one of them handled it. */
  protected emit(message: EmittedRuntimeMessage): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }
}
