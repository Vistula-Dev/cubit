import { z } from 'zod'
import { ProviderChild } from '../ProviderChild.ts'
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

/**
 * JSON-RPC 2.0 stdio transport for Antigravity (`agy acp`).
 * Handles standard JSON-RPC 2.0 envelopes and server-to-client requests.
 */
export class AcpClient {
  private readonly child: ProviderChild
  private readonly onMessage: AcpMessageHandler
  private readonly onAuthBanner?: () => void

  constructor({ onMessage, onAuthBanner, ...launch }: AcpClientOptions) {
    this.onMessage = onMessage
    this.onAuthBanner = onAuthBanner
    this.child = new ProviderChild({
      ...launch,
      name: 'Antigravity',
      envelope: { jsonrpc: '2.0' },
      maxLineLength: 16 * 1024 * 1024,
      onLine: (line) => this.readLine(line)
    })
  }

  get running(): boolean {
    return this.child.running
  }

  private readLine(line: string): void {
    if (line.startsWith('Open the following link to authenticate')) return this.onAuthBanner?.()
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      // The CLI prints other notices between messages.
      return
    }
    this.receive(message)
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
      this.child.pending.reject(
        message.id,
        (method) => new AcpRequestError(method, message.error.code, message.error.message)
      )
    else this.child.pending.resolve(message.id, message.result)
  }

  notify(method: string, params: object): void {
    this.child.write({ jsonrpc: '2.0', method, params })
  }

  respondResult(id: number | string, result: unknown): void {
    try {
      this.child.write({ jsonrpc: '2.0', id, result })
    } catch {
      /* Process already exited. */
    }
  }

  respondError(id: number | string, code: number, message: string): void {
    try {
      this.child.write({ jsonrpc: '2.0', id, error: { code, message } })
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
    return this.child.pending.request(method, params, schema, timeout, signal)
  }

  stop(): Promise<void> {
    return this.child.stop()
  }
}
