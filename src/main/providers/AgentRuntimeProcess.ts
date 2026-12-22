import type { z } from 'zod'

export type RuntimeMessageListener = (message: unknown) => boolean | void

/**
 * The app-server surface every Agent Runtime exposes to conversations and Agent Runs.
 * Codex implements it natively; other runtimes adapt their own protocol onto it.
 */
export interface AgentRuntimeProcess {
  readonly running: boolean
  /** Whether a Turn is running, where the runtime can tell. */
  readonly busy?: boolean
  onMessage: (listener: RuntimeMessageListener) => () => void
  /**
   * `timeout` limits the wait for a Codex reply only; the adapters of other runtimes set their own
   * limits. `signal` may be checked only before the request starts.
   */
  request: <T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout?: number,
    signal?: AbortSignal
  ) => Promise<T>
  /** Answers to a request. They do nothing once the process has stopped. */
  approve: (id: number | string) => void
  decline: (id: number | string) => void
  acceptElicitation: (id: number | string, content: Record<string, unknown>) => void
  declineElicitation: (id: number | string) => void
  stop: () => Promise<void>
}
