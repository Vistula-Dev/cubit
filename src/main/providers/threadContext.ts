import { z } from 'zod'
import { UserFacingError } from '../UserFacingError.ts'

/** Whether a runtime can do something. `unknown` means that nothing has confirmed it either way. */
export type RuntimeSupport = 'supported' | 'unsupported' | 'unknown'

/**
 * A token count of one Thread. `unsupported` means that the runtime has no way to report it, and
 * `unknown` that it has not reported it for the current model and session.
 */
export type TokenReading =
  | { status: 'measured'; tokens: number; quality: 'reported' | 'estimated' }
  | { status: 'unknown' }
  | { status: 'unsupported' }

/** What the runtime can do about a full context by itself. */
export interface NativeCompaction {
  /** Compacts when the context reaches its threshold. */
  automatic: RuntimeSupport
  /** Compacts when Cubit asks for it. */
  manual: RuntimeSupport
  /** Compacts without holding up the Thread. */
  background: RuntimeSupport
}

/** The working context of one Thread. Subscription usage says nothing about it. */
export interface ThreadContext {
  /** What the model can hold. */
  maximum: TokenReading
  /** The smaller window that the user configured in the runtime. */
  configured: TokenReading
  /** The usage at which this session compacts automatically. */
  threshold: TokenReading
  used: TokenReading
  compaction: NativeCompaction
}

export interface ThreadContextRequest {
  threadId: string
  cwd: string
  /** The model of the next Turn. Without it, the model that the Thread already uses. */
  model?: string
}

export type CompactionOutcome =
  | { status: 'completed' | 'cancelled' | 'unsupported'; message?: undefined }
  | { status: 'failed'; message: string }

/** Reports native compaction, also when the runtime started it by itself. */
export const compactionUpdatedSchema = z.object({
  method: z.literal('thread/compaction/updated'),
  params: z.object({
    threadId: z.string().min(1).max(200),
    trigger: z.enum(['automatic', 'manual']),
    status: z.enum(['started', 'completed', 'cancelled', 'failed']),
    message: z.string().max(10_000).optional()
  })
})
export type CompactionUpdated = z.infer<typeof compactionUpdatedSchema>
export type CompactionTrigger = CompactionUpdated['params']['trigger']
/** A step of a compaction, with the reason if it failed. */
export type CompactionStep = Pick<CompactionUpdated['params'], 'status' | 'message'>

export function compactionUpdated(
  threadId: string,
  trigger: CompactionTrigger,
  { status, message }: CompactionStep
): CompactionUpdated {
  return {
    method: 'thread/compaction/updated',
    params: { threadId, trigger, status, ...(message ? { message: message.slice(0, 10_000) } : {}) }
  }
}

/** Waits for the end of a compaction, if there is one, before its Thread is used again. */
export async function compactionEnd(
  ended: Promise<unknown> | undefined,
  signal?: AbortSignal
): Promise<void> {
  if (!ended) return
  const cancelled = new Promise<never>((_, reject) => {
    const abort = (): void => reject(new UserFacingError('Provider operation cancelled.'))
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
  })
  await Promise.race([ended, cancelled])
}

export const unknownTokens: TokenReading = { status: 'unknown' }
export const unsupportedTokens: TokenReading = { status: 'unsupported' }

/** A reading of a count that a runtime may leave out. */
export function tokenReading(
  tokens: number | null | undefined,
  quality: 'reported' | 'estimated' = 'reported'
): TokenReading {
  return tokens == null ? unknownTokens : { status: 'measured', tokens, quality }
}
