import { UserFacingError } from '../../UserFacingError.ts'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { z } from 'zod'
import { PendingRequests } from '../PendingRequests.ts'
import { spawnProviderProcess, terminateProcessTree } from '../processTree.ts'
import { AcpRequestError } from './AcpRequestError.ts'

const jsonRpcMessageSchema = z.union([
  z
    .object({
      id: z.union([z.number().int(), z.string()]),
      result: z.unknown()
    })
    .refine((value) => 'result' in value),
  z.object({
    id: z.union([z.number().int(), z.string()]).nullable(),
    error: z.object({
      code: z.number().int(),
      message: z.string(),
      data: z.unknown().optional()
    })
  }),
  z.object({
    method: z.string().max(200),
    params: z.unknown().optional(),
    id: z.union([z.number().int(), z.string()]).optional()
  })
])

export interface AcpIncomingMessage {
  method: string
  params?: unknown
  id?: number | string
}

export type AcpMessageHandler = (message: AcpIncomingMessage) => boolean | void

export interface AcpClientOptions {
  executable: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd: string
  onMessage: AcpMessageHandler
  onAuthBanner?: () => void
  onExit: () => void
}

const maxBufferBytes = 16 * 1024 * 1024

/**
 * JSON-RPC 2.0 stdio transport for Antigravity (`agy acp`).
 * Handles standard JSON-RPC 2.0 envelopes, server-to-client requests, and safe process-tree cleanup.
 */
export class AcpClient {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly pending = new PendingRequests('Antigravity', (id, method, params) =>
    this.write({ jsonrpc: '2.0', id, method, params })
  )
  private readonly decoder = new StringDecoder('utf8')
  private readonly onMessage: AcpMessageHandler
  private readonly onAuthBanner?: () => void
  private buffer = ''
  private stopping: Promise<void> | undefined
  private closed: Promise<void>
  private ended = false

  constructor(options: AcpClientOptions) {
    this.onMessage = options.onMessage
    this.onAuthBanner = options.onAuthBanner
    this.child = spawnProviderProcess(options.executable, options.args, options.env, options.cwd)
    this.closed = new Promise((resolve) => {
      this.child.once('close', () => {
        this.ended = true
        this.pending.rejectAll('Antigravity process exited. Refresh to reconnect.')
        options.onExit()
        resolve()
      })
    })
    this.child.on('error', () =>
      this.pending.rejectAll('Could not launch the Antigravity executable.')
    )
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      stream.on('error', () => {
        this.pending.rejectAll('Antigravity communication stream closed.')
        void this.stop()
      })
    }
    this.child.stderr.resume()
    this.child.stdout.on('data', (chunk: Buffer) => this.handleStdout(chunk))
  }

  get running(): boolean {
    return !this.ended && this.child.pid !== undefined
  }

  private handleStdout(chunk: Buffer): void {
    this.buffer += this.decoder.write(chunk)
    if (this.buffer.length > maxBufferBytes) {
      this.pending.rejectAll('Antigravity sent oversized protocol data.')
      void this.stop()
      return
    }
    let index: number
    while ((index = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      if (!line) continue
      if (line.startsWith('Open the following link to authenticate')) {
        this.onAuthBanner?.()
        continue
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        continue
      }
      this.receive(parsed)
    }
  }

  private receive(value: unknown): void {
    const parsed = jsonRpcMessageSchema.safeParse(value)
    if (!parsed.success) return
    const message = parsed.data
    if ('method' in message) {
      const handled = this.onMessage(message) === true
      if (message.id !== undefined && !handled) {
        this.respondError(message.id, -32601, 'Method not supported')
      }
      return
    }
    if ('error' in message)
      this.pending.reject(
        message.id,
        (method) => new AcpRequestError(method, message.error.code, message.error.message)
      )
    else this.pending.resolve(message.id, message.result)
  }

  private write(value: unknown): void {
    if (!this.running || this.stopping) throw new UserFacingError('Antigravity is stopped.')
    this.child.stdin.write(JSON.stringify(value) + '\n')
  }

  notify(method: string, params: object): void {
    this.write({ jsonrpc: '2.0', method, params })
  }

  respondResult(id: number | string, result: unknown): void {
    try {
      this.write({ jsonrpc: '2.0', id, result })
    } catch {
      /* Process already exited. */
    }
  }

  respondError(id: number | string, code: number, message: string): void {
    try {
      this.write({ jsonrpc: '2.0', id, error: { code, message } })
    } catch {
      /* Process already exited. */
    }
  }

  request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout = 90_000,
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
