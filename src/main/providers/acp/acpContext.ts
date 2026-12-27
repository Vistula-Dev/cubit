import { z } from 'zod'
import {
  tokenReading,
  unsupportedTokens,
  type RuntimeSupport,
  type ThreadContext,
  type ThreadContextRequest
} from '../threadContext.ts'
import type { ContextMeasurements } from '../ContextMeasurements.ts'

const acpContextUpdateSchema = z.discriminatedUnion('sessionUpdate', [
  z.object({
    sessionUpdate: z.literal('usage_update'),
    used: z.number().int().nonnegative(),
    size: z.number().int().nonnegative()
  }),
  z.object({
    sessionUpdate: z.literal('available_commands_update'),
    availableCommands: z.array(z.object({ name: z.string() }))
  })
])

/** Keeps what a `session/update` tells about the context of its session. */
export function trackAcpContext(
  contexts: ContextMeasurements,
  sessionId: string,
  update: unknown
): void {
  const { data } = acpContextUpdateSchema.safeParse(update)
  if (data?.sessionUpdate === 'usage_update')
    // A size of zero stands for a model whose limit the agent does not know.
    contexts.report(sessionId, { used: data.used, maximum: data.size || undefined })
  if (data?.sessionUpdate === 'available_commands_update')
    contexts.report(sessionId, {
      offersCompaction: data.availableCommands.some(({ name }) => name === 'compact')
    })
}

/** ACP reports usage and the size of the window, but neither a threshold nor what is configured. */
export function acpThreadContext(
  contexts: ContextMeasurements,
  { threadId, model }: ThreadContextRequest,
  manual: RuntimeSupport
): ThreadContext {
  const { maximum, used } = contexts.read(threadId, model)
  return {
    maximum: tokenReading(maximum),
    configured: unsupportedTokens,
    threshold: unsupportedTokens,
    used: tokenReading(used),
    compaction: { automatic: 'supported', manual, background: 'unknown' }
  }
}
