import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { z } from 'zod'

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

export class AcpRequestError extends Error {
  readonly code: number
  readonly method: string
  readonly rpcMessage: string

  constructor(method: string, code: number, rpcMessage: string) {
    super(`ACP request ${method} failed (RPC ${code}).`)
    this.name = 'AcpRequestError'
    this.method = method
    this.code = code
    this.rpcMessage = rpcMessage
  }
}

interface PendingRequest {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  cleanup: () => void
}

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
  private readonly pending = new Map<number, PendingRequest>()
  private readonly decoder = new StringDecoder('utf8')
  private readonly onMessage: AcpMessageHandler
  private readonly onAuthBanner?: () => void
  private sequence = 0
  private buffer = ''
  private stopping: Promise<void> | undefined
  private closed: Promise<void>
  private ended = false

  constructor(options: AcpClientOptions) {
    this.onMessage = options.onMessage
    this.onAuthBanner = options.onAuthBanner
    this.child = spawn(options.executable, options.args, {
      env: options.env,
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: 'pipe'
    })
    this.closed = new Promise((resolve) => {
      this.child.once('close', () => {
        this.ended = true
        this.fail('Antigravity process exited. Refresh to reconnect.')
        options.onExit()
        resolve()
      })
    })
    this.child.once('exit', () => {
      if (process.platform !== 'win32' && this.child.pid) {
        try {
          process.kill(-this.child.pid, 'SIGKILL')
        } catch {
          /* Process group already gone. */
        }
      }
    })
    this.child.on('error', () => this.fail('Could not launch the Antigravity executable.'))
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      stream.on('error', () => {
        this.fail('Antigravity communication stream closed.')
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
      this.fail('Antigravity sent oversized protocol data.')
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
    if (typeof message.id !== 'number') return
    const pending = this.pending.get(message.id)
    if (!pending) return
    pending.cleanup()
    this.pending.delete(message.id)
    if ('error' in message) {
      pending.reject(new AcpRequestError(pending.method, message.error.code, message.error.message))
    } else {
      pending.resolve(message.result)
    }
  }

  private fail(message: string): void {
    for (const pending of this.pending.values()) {
      pending.cleanup()
      pending.reject(new Error(message))
    }
    this.pending.clear()
  }

  private write(value: unknown): void {
    if (!this.running || this.stopping) throw new Error('Antigravity is stopped.')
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

  async request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout = 90_000,
    signal?: AbortSignal
  ): Promise<T> {
    const id = ++this.sequence
    const value = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        cleanup()
        reject(new Error('Antigravity request timed out.'))
      }, timeout)
      const abort = (): void => {
        this.pending.delete(id)
        cleanup()
        reject(new Error('Provider operation cancelled.'))
      }
      const cleanup = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      this.pending.set(id, { method, resolve, reject, timer, cleanup })
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      try {
        this.write({ jsonrpc: '2.0', id, method, params })
      } catch {
        cleanup()
        this.pending.delete(id)
        reject(new Error('Antigravity is stopped.'))
      }
    })
    const result = schema.safeParse(value)
    if (!result.success) throw new Error('Provider response did not match the expected protocol.')
    return result.data
  }

  stop(): Promise<void> {
    this.stopping ??= this.terminate()
    return this.stopping
  }

  private async terminate(): Promise<void> {
    this.fail('Provider operation cancelled.')
    const pid = this.child.pid
    if (!pid || this.ended) return this.closed
    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        const killer = spawn(
          join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(pid), '/T', '/F'],
          { windowsHide: true, shell: false, stdio: 'ignore', timeout: 3000 }
        )
        killer.once('error', () => {
          this.child.kill()
          resolve()
        })
        killer.once('close', (code) => {
          if (code !== 0) this.child.kill()
          resolve()
        })
      })
    } else {
      try {
        process.kill(-pid, 'SIGTERM')
      } catch {
        /* Already exited. */
      }
    }
    const force = setTimeout(() => {
      try {
        if (process.platform === 'win32') this.child.kill('SIGKILL')
        else process.kill(-pid, 'SIGKILL')
      } catch {
        /* Already exited. */
      }
    }, 1500)
    try {
      await this.closed
    } finally {
      clearTimeout(force)
    }
  }
}
