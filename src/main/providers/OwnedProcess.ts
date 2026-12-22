import { UserFacingError } from '../UserFacingError.ts'
import type { z } from 'zod'
import type { AgentRuntimeProcess, RuntimeMessageListener } from './AgentRuntimeProcess.ts'
import { ProviderChild } from './ProviderChild.ts'
import { rpcMessageSchema } from './runtimeMessages.ts'

/** Receives every parsed JSON line instead of the built-in JSON-RPC handling. */
export type JsonLineReader = (value: unknown) => void

/** A provider that speaks JSON lines. Its raw output is never logged or persisted. */
export class OwnedProcess implements AgentRuntimeProcess {
  private readonly child: ProviderChild
  private readonly listeners = new Set<RuntimeMessageListener>()

  constructor(
    executable: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
    jsonLines: boolean | JsonLineReader,
    onExit: () => void
  ) {
    const read =
      typeof jsonLines === 'function' ? jsonLines : (value: unknown) => this.receive(value)
    this.child = new ProviderChild({
      name: 'Provider',
      executable,
      args,
      env,
      cwd,
      onLine: jsonLines ? (line) => read(JSON.parse(line)) : undefined,
      onExit
    })
  }

  get running(): boolean {
    return this.child.running
  }

  wait(): Promise<void> {
    return this.child.wait()
  }

  private receive(value: unknown): void {
    const message = rpcMessageSchema.parse(value)
    if ('method' in message) {
      let handled = false
      for (const listener of this.listeners) handled = listener(message) === true || handled
      // Settings never authorizes provider-initiated tools or arbitrary requests.
      if (message.id !== undefined && !handled)
        this.child.write({
          id: message.id,
          error: { code: -32601, message: 'Unsupported request' }
        })
      return
    }
    if ('error' in message)
      this.child.pending.reject(
        message.id,
        () => new UserFacingError(`Provider request failed (RPC ${message.error.code}).`)
      )
    else this.child.pending.resolve(message.id, message.result)
  }

  send(value: unknown): void {
    this.child.write(value)
  }

  endInput(): void {
    this.child.endInput()
  }

  initialized(): void {
    this.child.write({ method: 'initialized' })
  }

  onMessage(listener: RuntimeMessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  decline(id: number | string): void {
    this.child.write({ id, result: { decision: 'decline' } })
  }

  declineElicitation(id: number | string): void {
    this.child.write({ id, result: { action: 'decline', content: null } })
  }

  acceptElicitation(id: number | string, content: Record<string, unknown>): void {
    this.child.write({ id, result: { action: 'accept', content } })
  }

  approve(id: number | string): void {
    this.child.write({ id, result: { decision: 'accept' } })
  }

  request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout = 15000,
    signal?: AbortSignal
  ): Promise<T> {
    return this.child.pending.request(method, params, schema, timeout, signal)
  }

  stop(): Promise<void> {
    return this.child.stop()
  }
}
