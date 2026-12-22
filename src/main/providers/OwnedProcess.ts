import { UserFacingError } from '../UserFacingError.ts'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import type { z } from 'zod'
import type { AgentRuntimeProcess, RuntimeMessageListener } from './AgentRuntimeProcess.ts'
import { PendingRequests } from './PendingRequests.ts'
import { spawnProviderProcess, terminateProcessTree } from './processTree.ts'
import { rpcMessageSchema } from './runtimeMessages.ts'

type MessageListener = RuntimeMessageListener
// Receives every parsed JSON line instead of the built-in JSON-RPC handling.
export type JsonLineReader = (value: unknown) => void

// Raw provider output never leaves this class and is never logged or persisted.
export class OwnedProcess implements AgentRuntimeProcess {
  private child: ChildProcessWithoutNullStreams
  private buffer = ''
  private decoder = new StringDecoder('utf8')
  private stopping: Promise<void> | undefined
  private closed: Promise<void>
  private ended = false
  private exitCode: number | null | undefined
  private listeners = new Set<MessageListener>()
  private readonly pending = new PendingRequests('Provider', (id, method, params) =>
    this.write({ id, method, params })
  )

  constructor(
    executable: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
    jsonLines: boolean | JsonLineReader,
    onExit: () => void
  ) {
    this.child = spawnProviderProcess(executable, args, env, cwd)
    this.closed = new Promise((resolve) => {
      this.child.once('close', (code) => {
        this.ended = true
        this.exitCode = code
        this.pending.rejectAll('Provider process exited. Refresh to reconnect.')
        onExit()
        resolve()
      })
    })
    this.child.on('error', () =>
      this.pending.rejectAll('Could not launch the provider executable.')
    )
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      stream.on('error', () => {
        this.pending.rejectAll('Provider communication stream closed.')
        void this.stop()
      })
    }
    this.child.stderr.resume()
    this.child.stdout.on('data', (chunk: Buffer) => {
      if (!jsonLines) return
      try {
        this.buffer += this.decoder.write(chunk)
        if (this.buffer.length > 4 * 1024 * 1024) throw new Error()
        let index: number
        while ((index = this.buffer.indexOf('\n')) !== -1) {
          const line = this.buffer.slice(0, index).trim()
          this.buffer = this.buffer.slice(index + 1)
          if (!line) continue
          const value: unknown = JSON.parse(line)
          if (typeof jsonLines === 'function') jsonLines(value)
          else this.receive(value)
        }
      } catch {
        this.pending.rejectAll('Provider sent invalid or oversized JSON-lines data.')
        void this.stop()
      }
    })
  }

  get running(): boolean {
    return !this.ended && this.child.pid !== undefined
  }

  async wait(): Promise<void> {
    await this.closed
    if (this.exitCode !== 0) throw new UserFacingError('Provider command failed.')
  }

  private receive(value: unknown): void {
    const message = rpcMessageSchema.parse(value)
    if ('method' in message) {
      let handled = false
      for (const listener of this.listeners) handled = listener(message) === true || handled
      // Settings never authorizes provider-initiated tools or arbitrary requests.
      if (message.id !== undefined && !handled)
        this.write({ id: message.id, error: { code: -32601, message: 'Unsupported request' } })
      return
    }
    if ('error' in message)
      this.pending.reject(
        message.id,
        () => new UserFacingError(`Provider request failed (RPC ${message.error.code}).`)
      )
    else this.pending.resolve(message.id, message.result)
  }

  private write(value: unknown): void {
    if (!this.running || this.stopping) throw new UserFacingError('Provider is stopped.')
    this.child.stdin.write(JSON.stringify(value) + '\n')
  }

  send(value: unknown): void {
    this.write(value)
  }

  endInput(): void {
    if (this.running && !this.stopping) this.child.stdin.end()
  }

  initialized(): void {
    this.write({ method: 'initialized' })
  }

  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  decline(id: number | string): void {
    this.write({ id, result: { decision: 'decline' } })
  }

  declineElicitation(id: number | string): void {
    this.write({ id, result: { action: 'decline', content: null } })
  }

  acceptElicitation(id: number | string, content: Record<string, unknown>): void {
    this.write({ id, result: { action: 'accept', content } })
  }

  approve(id: number | string): void {
    this.write({ id, result: { decision: 'accept' } })
  }

  request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout = 15000,
    signal?: AbortSignal
  ): Promise<T> {
    return this.pending.request(method, params, schema, timeout, signal)
  }

  stop(): Promise<void> {
    this.stopping ??= this.terminate()
    return this.stopping
  }

  private async terminate(): Promise<void> {
    this.pending.rejectAll('Provider operation cancelled.')
    await terminateProcessTree(this.child, () => this.ended, this.closed)
  }
}
