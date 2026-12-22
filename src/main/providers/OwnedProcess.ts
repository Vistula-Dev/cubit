import { UserFacingError } from '../UserFacingError.ts'
import type { z } from 'zod'
import type { AgentRuntimeProcess, RuntimeMessageListener } from './AgentRuntimeProcess.ts'
import { ProviderChild, type ProviderChildOptions } from './ProviderChild.ts'
import { rpcMessageSchema } from './runtimeMessages.ts'

interface OwnedProcessOptions extends Pick<
  ProviderChildOptions,
  'executable' | 'args' | 'env' | 'cwd' | 'onExit'
> {
  /** What happens to the JSON lines the process prints: a function receives each parsed line. */
  output: 'rpc' | 'ignore' | ((value: unknown) => void)
}

/** A provider that speaks JSON lines. Its raw output is never logged or persisted. */
export class OwnedProcess implements AgentRuntimeProcess {
  private readonly child: ProviderChild
  private readonly listeners = new Set<RuntimeMessageListener>()

  constructor({ output, ...launch }: OwnedProcessOptions) {
    const read = output === 'rpc' ? (value: unknown) => this.receive(value) : output
    this.child = new ProviderChild({
      ...launch,
      name: 'Provider',
      onLine: read === 'ignore' ? undefined : (line) => read(JSON.parse(line))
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
        this.reply({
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

  /** Answers the process. An answer that comes after it stopped is dropped. */
  reply(value: unknown): void {
    this.child.writeIfRunning(value)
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
    this.reply({ id, result: { decision: 'decline' } })
  }

  declineElicitation(id: number | string): void {
    this.reply({ id, result: { action: 'decline', content: null } })
  }

  acceptElicitation(id: number | string, content: Record<string, unknown>): void {
    this.reply({ id, result: { action: 'accept', content } })
  }

  approve(id: number | string): void {
    this.reply({ id, result: { decision: 'accept' } })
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
