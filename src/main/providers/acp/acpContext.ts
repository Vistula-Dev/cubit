import { z } from 'zod'
import {
  tokenReading,
  unsupportedTokens,
  type RuntimeSupport,
  type ThreadContext,
  type ThreadContextRequest,
  type TokenReading
} from '../threadContext.ts'
import type { ContextMeasurements } from '../ContextMeasurements.ts'

const nonNegativeInt = z.number().int().nonnegative().optional().catch(undefined)

const availableCommandsUpdateSchema = z.object({
  sessionUpdate: z.literal('available_commands_update'),
  availableCommands: z.array(z.object({ name: z.string() }))
})

const acpContextUpdateSchema = z.discriminatedUnion('sessionUpdate', [
  z.object({
    sessionUpdate: z.literal('usage_update'),
    used: nonNegativeInt,
    size: nonNegativeInt
  }),
  availableCommandsUpdateSchema
])

/** Reads whether an `available_commands_update` advertises `compact`, or undefined otherwise. */
export function parseAcpCompactionCommand(update: unknown): boolean | undefined {
  const { data } = availableCommandsUpdateSchema.safeParse(update)
  if (!data) return undefined
  return data.availableCommands.some(({ name }) => name.trim().replace(/^\//, '') === 'compact')
}

const acpConfigOptionsSchema = z.array(
  z
    .object({
      id: z.string().optional(),
      category: z.string().optional(),
      currentValue: z.unknown().optional()
    })
    .loose()
)

export interface AcpContextCapabilities {
  automatic: RuntimeSupport
  manual: RuntimeSupport
  threshold?: TokenReading
}

/** Reads the active model selected in an ACP `configOptions` array, if any. */
export function acpSelectedModel(configOptions: unknown): string | undefined {
  const parsed = acpConfigOptionsSchema.safeParse(configOptions)
  if (!parsed.success) return undefined
  const option = parsed.data.find((entry) => entry.id === 'model' || entry.category === 'model')
  if (typeof option?.currentValue !== 'string') return undefined
  const model = option.currentValue.trim()
  return model || undefined
}

/** Keeps what a `session/update` tells about the context of its session. */
export function trackAcpContext(
  contexts: ContextMeasurements,
  sessionId: string,
  update: unknown
): void {
  const { data } = acpContextUpdateSchema.safeParse(update)
  if (data?.sessionUpdate === 'usage_update') {
    if (data.used === undefined && data.size === undefined) return
    // A size of zero stands for a model whose limit the agent does not know.
    contexts.report(sessionId, {
      used: data.used,
      maximum: data.size && data.size > 0 ? data.size : undefined
    })
  }
  if (data?.sessionUpdate === 'available_commands_update') {
    contexts.report(sessionId, {
      compactionCommand: data.availableCommands.some(
        ({ name }) => name.trim().replace(/^\//, '') === 'compact'
      )
    })
  }
}

/** ACP reports usage and the size of the window, and leaves unadvertised policies to each harness. */
export function acpThreadContext(
  contexts: ContextMeasurements,
  { threadId, model }: ThreadContextRequest,
  { automatic, manual, threshold = unsupportedTokens }: AcpContextCapabilities
): ThreadContext {
  const { maximum, used } = contexts.read(threadId, model)
  return {
    maximum: tokenReading(maximum),
    configured: unsupportedTokens,
    threshold,
    used: tokenReading(used),
    compaction: { automatic, manual, background: 'unknown' }
  }
}
