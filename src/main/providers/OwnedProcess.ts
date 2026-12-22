import { UserFacingError } from '../UserFacingError.ts'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { z } from 'zod'
import type { AgentRuntimeProcess, RuntimeMessageListener } from './AgentRuntimeProcess.ts'
import { spawnProviderProcess, terminateProcessTree } from './processTree.ts'
import { rpcMessageSchema } from './protocol.ts'

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  cleanup: () => void
}

type MessageListener = RuntimeMessageListener
// Receives every parsed JSON line instead of the built-in JSON-RPC handling.
export type JsonLineReader = (value: unknown) => void

// Raw provider output never leaves this class and is never logged or persisted.
export class OwnedProcess implements AgentRuntimeProcess {
  private child: ChildProcessWithoutNullStreams
  private pending = new Map<number, PendingRequest>()
  private sequence = 0
  private buffer = ''
  private decoder = new StringDecoder('utf8')
  private stopping: Promise<void> | undefined
  private closed: Promise<void>
  private ended = false
  private exitCode: number | null | undefined
  private listeners = new Set<MessageListener>()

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
        this.fail('Provider process exited. Refresh to reconnect.')
        onExit()
        resolve()
      })
    })
    this.child.on('error', () => this.fail('Could not launch the provider executable.'))
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      stream.on('error', () => {
        this.fail('Provider communication stream closed.')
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
        this.fail('Provider sent invalid or oversized JSON-lines data.')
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

  private fail(message: string): void {
    for (const pending of this.pending.values()) {
      pending.cleanup()
      pending.reject(new UserFacingError(message))
    }
    this.pending.clear()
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
    if (typeof message.id !== 'number') return
    const pending = this.pending.get(message.id)
    if (!pending) return
    pending.cleanup()
    this.pending.delete(message.id)
    if ('error' in message)
      pending.reject(new UserFacingError(`Provider request failed (RPC ${message.error.code}).`))
    else pending.resolve(message.result)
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

  async request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout = 15000,
    signal?: AbortSignal
  ): Promise<T> {
    const id = ++this.sequence
    const value = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        cleanup()
        reject(new UserFacingError('Provider request timed out.'))
      }, timeout)
      const abort = (): void => {
        this.pending.delete(id)
        cleanup()
        reject(new UserFacingError('Provider operation cancelled.'))
      }
      const cleanup = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      this.pending.set(id, { resolve, reject, timer, cleanup })
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      try {
        this.write({ id, method, params })
      } catch {
        cleanup()
        this.pending.delete(id)
        reject(new UserFacingError('Provider is stopped.'))
      }
    })
    const result = schema.safeParse(value)
    if (!result.success)
      throw new UserFacingError('Provider response did not match the expected protocol.')
    return result.data
  }

  stop(): Promise<void> {
    this.stopping ??= this.terminate()
    return this.stopping
  }

  private async terminate(): Promise<void> {
    this.fail('Provider operation cancelled.')
    await terminateProcessTree(this.child, () => this.ended, this.closed)
  }
}
