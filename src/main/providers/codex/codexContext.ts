import { z } from 'zod'
import type { OwnedProcess } from '../OwnedProcess.ts'

const id = z.string().min(1).max(200)
const tokens = z.number().int().positive().nullish().catch(null)

const configSchema = z.object({
  config: z.object({
    model_context_window: tokens,
    model_auto_compact_token_limit: tokens,
    model_auto_compact_token_limit_scope: z.string().nullish().catch(null)
  })
})

export interface CodexContextConfig {
  window?: number | null
  compactionLimit?: number | null
}

/** Reads the context settings that apply in a directory. They stay unknown on a failure. */
export async function readCodexContextConfig(
  process: Pick<OwnedProcess, 'request'>,
  cwd?: string,
  signal?: AbortSignal
): Promise<CodexContextConfig> {
  try {
    const { config } = await process.request(
      'config/read',
      cwd ? { cwd } : {},
      configSchema,
      5000,
      signal
    )
    return {
      window: config.model_context_window,
      // Another scope leaves out a part of the context, so its limit cannot be held against usage.
      compactionLimit:
        (config.model_auto_compact_token_limit_scope ?? 'total') === 'total'
          ? config.model_auto_compact_token_limit
          : null
    }
  } catch {
    signal?.throwIfAborted()
    return {}
  }
}

/** Whether a failed request is one that the installed Codex does not have. */
export function isUnknownCodexRequest(error: unknown): boolean {
  return (
    error instanceof Error &&
    /unknown variant `thread\/compact\/start`|method not found/i.test(String(error.cause))
  )
}

const compactionItem = z.object({ type: z.literal('contextCompaction') })

/** The Codex messages that tell about the context of a Thread. */
export const codexContextMessageSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('thread/tokenUsage/updated'),
    params: z.object({
      threadId: id,
      tokenUsage: z.object({
        last: z.object({ totalTokens: z.number().int().nonnegative() }),
        modelContextWindow: tokens
      })
    })
  }),
  z.object({
    method: z.literal('turn/started'),
    params: z.object({ threadId: id, turn: z.object({ id }) })
  }),
  z.object({
    method: z.literal('turn/completed'),
    params: z.object({
      threadId: id,
      turn: z.object({
        status: z.string(),
        error: z.object({ message: z.string() }).nullish().catch(null)
      })
    })
  }),
  z.object({
    method: z.enum(['item/started', 'item/completed']),
    params: z.object({ threadId: id, item: compactionItem })
  })
])
export type CodexContextMessage = z.infer<typeof codexContextMessageSchema>
