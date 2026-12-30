import { UserFacingError, userMessage } from '../UserFacingError.ts'
import type {
  AgentRuntimeProcess,
  OpenedThread,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest,
  SteerOutcome
} from './AgentRuntimeProcess.ts'
import type { EmittedRuntimeMessage, RuntimeSkill } from './runtimeMessages.ts'
import {
  compactionEnd,
  compactionUpdated,
  type CompactionOutcome,
  type CompactionStep,
  type RuntimeSupport,
  type ThreadContext,
  type ThreadContextRequest
} from './threadContext.ts'
import { ContextMeasurements } from './ContextMeasurements.ts'

type FinishedTurn = Extract<EmittedRuntimeMessage, { method: 'turn/completed' }>['params']['turn']

const compactionFailure = 'The Thread could not be compacted.'

interface RequestedCompaction {
  /** Known once its Turn has started. */
  turnId?: string
  /** The end of the compaction itself, if the runtime reported it. */
  reported?: CompactionOutcome
  turnFinished: (turn: FinishedTurn) => void
  ended: Promise<void>
}

/** The part that runtimes share which translate their own protocol for Cubit. */
export abstract class RuntimeAdapter implements AgentRuntimeProcess {
  protected stopped = false
  protected readonly contexts = new ContextMeasurements()
  private readonly listeners = new Set<RuntimeMessageListener>()
  /** The compactions that Cubit asked for, by Thread. */
  private readonly compactions = new Map<string, RequestedCompaction>()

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

  async steerTurn(): Promise<SteerOutcome> {
    return 'unsupported'
  }

  // Adapted runtimes start agents through a tool of their own.
  async supportsDelegation(): Promise<boolean> {
    return true
  }

  // Adapted runtimes offer no channel for the forms of MCP servers, so none is ever pending.
  declineElicitation(): void {
    return
  }

  /** Whether the Thread holds instructions for its first prompt, so that it has no history yet. */
  protected hasPendingInstructions(threadId: string): boolean {
    void threadId
    return false
  }

  /** Adapted runtimes compact through their own `/compact` command, which runs as a Turn. */
  async compactThread(
    request: ThreadContextRequest,
    signal?: AbortSignal
  ): Promise<CompactionOutcome> {
    const { threadId } = request
    if (signal?.aborted) return { status: 'cancelled' }
    if (this.manualCompaction(threadId) !== 'supported') return { status: 'unsupported' }
    if (this.hasPendingInstructions(threadId))
      return { status: 'failed', message: 'The Thread has nothing to compact yet.' }
    if (this.compactions.has(threadId))
      return { status: 'failed', message: 'The Thread is already being compacted.' }
    let turnFinished!: (turn: FinishedTurn) => void
    const finished = new Promise<FinishedTurn>((resolve) => (turnFinished = resolve))
    let end!: () => void
    const ended = new Promise<void>((resolve) => (end = resolve))
    const compaction: RequestedCompaction = { turnFinished, ended }
    this.compactions.set(threadId, compaction)
    let cancel: (() => void) | undefined
    try {
      const { id } = await this.startTurn(
        { ...request, input: [{ type: 'text', text: '/compact' }] },
        signal
      )
      compaction.turnId = id
      this.emit(compactionUpdated(threadId, 'manual', { status: 'started' }))
      // A provider that stops ends the Turn itself.
      cancel = () => void this.interruptTurn(threadId, id).catch(() => undefined)
      if (signal?.aborted) cancel()
      else signal?.addEventListener('abort', cancel, { once: true })
      const outcome = this.compactionOutcome(await finished, compaction.reported)
      if (outcome.status !== 'unsupported')
        this.emit(compactionUpdated(threadId, 'manual', { ...outcome, status: outcome.status }))
      return outcome
    } catch (error) {
      if (signal?.aborted) return { status: 'cancelled' }
      return { status: 'failed', message: userMessage(error, compactionFailure) }
    } finally {
      if (cancel) signal?.removeEventListener('abort', cancel)
      this.compactions.delete(threadId)
      // What was reported meanwhile is the size of the summary request, not of the new context.
      this.contexts.report(threadId, { used: undefined })
      end()
    }
  }

  /** Waits for a compaction, during which the Thread cannot be opened again. */
  protected compactionEnd(threadId: string | undefined, signal?: AbortSignal): Promise<void> {
    return compactionEnd(threadId ? this.compactions.get(threadId)?.ended : undefined, signal)
  }

  protected compactionOutcome(
    { status, error }: FinishedTurn,
    reported: CompactionOutcome | undefined
  ): CompactionOutcome {
    // A Turn can still be interrupted after it compacted.
    if (reported?.status === 'completed') return reported
    if (status === 'interrupted') return { status: 'cancelled' }
    if (status === 'failed') return { status, message: error?.message || compactionFailure }
    return reported ?? { status: 'completed' }
  }

  /** Takes note of a compaction that the runtime tells about during a Turn. */
  protected reportCompaction(threadId: string, step: CompactionStep): void {
    const compaction = this.compactions.get(threadId)
    if (!compaction) this.emit(compactionUpdated(threadId, 'automatic', step))
    else if (step.status === 'failed')
      compaction.reported = { status: 'failed', message: step.message || compactionFailure }
    else if (step.status !== 'started') compaction.reported = { status: step.status }
  }

  /** Keeps the Turn of a compaction from listeners, which would take it for one of their own. */
  private belongsToCompaction(message: EmittedRuntimeMessage): boolean {
    if (message.method === 'thread/compaction/updated' || !('threadId' in message.params))
      return false
    const compaction = this.compactions.get(message.params.threadId)
    if (!compaction) return false
    if (message.method !== 'turn/completed')
      return 'turnId' in message.params && message.params.turnId === compaction.turnId
    const { turn } = message.params
    // A Turn that fails at once can end before its id is known.
    if (compaction.turnId && compaction.turnId !== turn.id) return false
    compaction.turnFinished(turn)
    return true
  }

  protected assertUsable(signal?: AbortSignal): void {
    if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
    if (this.stopped) throw new UserFacingError('Provider is stopped.')
  }

  /** Sends a message to every listener and returns whether one of them handled it. */
  protected emit(message: EmittedRuntimeMessage): boolean {
    if (this.belongsToCompaction(message)) return false
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }
}
