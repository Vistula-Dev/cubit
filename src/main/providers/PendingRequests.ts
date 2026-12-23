import type { z } from 'zod'
import { UserFacingError } from '../UserFacingError.ts'

interface PendingRequest {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

type SendRequest = (id: number, method: string, params: object) => void

/** Matches the JSON-RPC requests sent to one process with their replies. */
export class PendingRequests {
  private readonly pending = new Map<number, PendingRequest>()
  private readonly name: string
  private readonly send: SendRequest
  private sequence = 0

  constructor(name: string, send: SendRequest) {
    this.name = name
    this.send = send
  }

  async request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    timeout: number,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
    const id = ++this.sequence
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        this.pending.set(id, { method, resolve, reject })
        timer = setTimeout(
          () => reject(new UserFacingError(`${this.name} request timed out.`)),
          timeout
        )
        abort = () => reject(new UserFacingError('Provider operation cancelled.'))
        signal?.addEventListener('abort', abort, { once: true })
        try {
          this.send(id, method, params)
        } catch {
          reject(new UserFacingError(`${this.name} is stopped.`))
        }
      })
      const result = schema.safeParse(value)
      if (!result.success)
        throw new UserFacingError(
          `Provider response to ${method} did not match the expected protocol.`,
          { cause: result.error }
        )
      return result.data
    } finally {
      this.pending.delete(id)
      clearTimeout(timer)
      if (abort) signal?.removeEventListener('abort', abort)
    }
  }

  resolve(id: number | string | null, result: unknown): void {
    if (typeof id === 'number') this.pending.get(id)?.resolve(result)
  }

  reject(id: number | string | null, failure: (method: string) => Error): void {
    const request = typeof id === 'number' ? this.pending.get(id) : undefined
    request?.reject(failure(request.method))
  }

  rejectAll(message: string): void {
    for (const { reject } of this.pending.values()) reject(new UserFacingError(message))
  }
}
