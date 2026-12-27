import { z } from 'zod'
import { UserFacingError } from '../../UserFacingError.ts'
import { OwnedProcess, type OwnedProcessOptions } from '../OwnedProcess.ts'
import {
  tokenReading,
  unknownTokens,
  unsupportedTokens,
  type ThreadContext
} from '../threadContext.ts'

const queryTimeoutMs = 15_000
const tokens = z.number().int().positive().optional().catch(undefined)

const contextUsageSchema = z.object({
  totalTokens: z.number().int().nonnegative().optional().catch(undefined),
  /** The window that applies, which a setting can make smaller than that of the model. */
  maxTokens: tokens,
  rawMaxTokens: tokens,
  autoCompactThreshold: tokens,
  isAutoCompactEnabled: z.boolean().optional().catch(undefined)
})
type ClaudeContextUsage = z.infer<typeof contextUsageSchema>

const contextResponseSchema = z.object({
  type: z.literal('control_response'),
  response: z.object({ response: contextUsageSchema.optional() })
})

/** A Claude Code process that only answers how full a session is, without a model request. */
export class ClaudeContextQuery {
  private readonly child: OwnedProcess
  private readonly usage: Promise<ClaudeContextUsage>

  constructor(options: Omit<OwnedProcessOptions, 'output' | 'onExit'>) {
    let answer!: (usage: ClaudeContextUsage) => void
    this.usage = new Promise((resolve) => (answer = resolve))
    this.child = new OwnedProcess({
      ...options,
      output: (line) => {
        const { data } = contextResponseSchema.safeParse(line)
        if (data) answer(data.response.response ?? {})
      },
      onExit: () => answer({})
    })
  }

  /** Reads the usage, which stays empty when Claude Code cannot tell. */
  async read(signal?: AbortSignal): Promise<ClaudeContextUsage> {
    const stop = (): void => void this.stop()
    const timer = setTimeout(stop, queryTimeoutMs)
    signal?.addEventListener('abort', stop, { once: true })
    try {
      this.child.reply({
        type: 'control_request',
        request_id: 'context',
        // The summary is counted locally. Older versions ignore the detail and count remotely.
        request: { subtype: 'get_context_usage', detail: 'summary' }
      })
      const usage = await this.usage
      if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
      return usage
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      await this.stop()
    }
  }

  stop(): Promise<void> {
    return this.child.stop()
  }
}

export function claudeThreadContext(usage: ClaudeContextUsage): ThreadContext {
  const { maxTokens, rawMaxTokens, isAutoCompactEnabled: automatic } = usage
  return {
    maximum: tokenReading(rawMaxTokens),
    configured:
      maxTokens && rawMaxTokens && maxTokens < rawMaxTokens
        ? tokenReading(maxTokens)
        : unknownTokens,
    threshold: automatic === false ? unsupportedTokens : tokenReading(usage.autoCompactThreshold),
    used: tokenReading(usage.totalTokens, 'estimated'),
    compaction: {
      automatic: automatic === undefined ? 'unknown' : automatic ? 'supported' : 'unsupported',
      manual: 'supported',
      background: 'unknown'
    }
  }
}
