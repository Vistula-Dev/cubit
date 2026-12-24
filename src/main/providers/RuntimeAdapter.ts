import { UserFacingError } from '../UserFacingError.ts'
import type {
  AgentRuntimeProcess,
  OpenedThread,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from './AgentRuntimeProcess.ts'
import type { EmittedRuntimeMessage, RuntimeSkill } from './runtimeMessages.ts'

/** The part that runtimes share which translate their own protocol for Cubit. */
export abstract class RuntimeAdapter implements AgentRuntimeProcess {
  protected stopped = false
  private readonly listeners = new Set<RuntimeMessageListener>()

  abstract readonly running: boolean
  onBusyChanged?: () => void
  abstract readonly busy: boolean
  abstract openThread(request: OpenThreadRequest, signal?: AbortSignal): Promise<OpenedThread>
  abstract startTurn(request: StartTurnRequest, signal?: AbortSignal): Promise<StartedTurn>
  abstract interruptTurn(threadId: string, turnId: string): Promise<void>
  abstract closeThread(threadId: string): Promise<void>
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
