import { z } from 'zod'
import {
  tokenReading,
  unknownTokens,
  unsupportedTokens,
  type ThreadContext
} from '../threadContext.ts'

const tokens = z.number().int().positive().optional().catch(undefined)

export const contextUsageSchema = z.object({
  totalTokens: z.number().int().nonnegative().optional().catch(undefined),
  /** The window that applies, which a setting can make smaller than that of the model. */
  maxTokens: tokens,
  rawMaxTokens: tokens,
  autoCompactThreshold: tokens,
  isAutoCompactEnabled: z.boolean().optional().catch(undefined)
})
export type ClaudeContextUsage = z.infer<typeof contextUsageSchema>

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
