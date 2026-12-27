import { z } from 'zod'

// Claude Code `--output-format stream-json` lines. Unknown line types are ignored for forward compatibility.
const parentToolUseId = z.string().nullable().optional()

export const claudeTextBlockSchema = z.object({ type: z.literal('text'), text: z.string() })
export const claudeThinkingBlockSchema = z.object({
  type: z.literal('thinking'),
  thinking: z.string()
})
export const claudeToolUseBlockSchema = z.object({
  type: z.literal('tool_use'),
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  input: z.record(z.string(), z.unknown())
})
export type ClaudeToolUseBlock = z.infer<typeof claudeToolUseBlockSchema>
export const claudeToolResultBlockSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string().min(1).max(200),
  content: z
    .union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))])
    .optional(),
  is_error: z.boolean().optional()
})
export type ClaudeToolResultBlock = z.infer<typeof claudeToolResultBlockSchema>

const contentBlockSchema = z.object({ type: z.string() }).loose()

export const claudeStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message_start'), message: z.object({ id: z.string().min(1) }) }),
  z.object({
    type: z.literal('content_block_start'),
    index: z.number().int().nonnegative(),
    content_block: contentBlockSchema
  }),
  z.object({
    type: z.literal('content_block_delta'),
    index: z.number().int().nonnegative(),
    delta: z.discriminatedUnion('type', [
      z.object({ type: z.literal('text_delta'), text: z.string() }),
      z.object({ type: z.literal('thinking_delta'), thinking: z.string() }),
      z.object({ type: z.literal('input_json_delta') }).loose(),
      z.object({ type: z.literal('signature_delta') }).loose()
    ])
  })
])

export const claudeCanUseToolSchema = z.object({
  subtype: z.literal('can_use_tool'),
  tool_name: z.string().min(1).max(200),
  input: z.record(z.string(), z.unknown()),
  tool_use_id: z.string().min(1).max(200).optional(),
  description: z.string().max(10_000).optional()
})

export const claudeStreamLineSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('system'),
    subtype: z.string(),
    session_id: z.string().optional(),
    status: z.string().nullish().catch(undefined),
    compact_result: z.string().optional().catch(undefined),
    compact_error: z.string().optional().catch(undefined)
  }),
  z.object({
    type: z.literal('stream_event'),
    parent_tool_use_id: parentToolUseId,
    event: z.object({ type: z.string() }).loose()
  }),
  z.object({
    type: z.literal('assistant'),
    parent_tool_use_id: parentToolUseId,
    message: z.object({ id: z.string().min(1), content: z.array(contentBlockSchema) })
  }),
  z.object({
    type: z.literal('user'),
    parent_tool_use_id: parentToolUseId,
    message: z.object({ content: z.union([z.string(), z.array(contentBlockSchema)]) })
  }),
  z.object({
    type: z.literal('result'),
    subtype: z.string(),
    is_error: z.boolean(),
    result: z.string().optional(),
    structured_output: z.unknown().optional(),
    errors: z.array(z.string()).optional()
  }),
  z.object({
    type: z.literal('control_request'),
    request_id: z.string().min(1).max(200),
    request: z.object({ subtype: z.string() }).loose()
  }),
  z.object({
    type: z.literal('rate_limit_event'),
    rate_limit_info: z.object({
      rateLimitType: z.string().max(200).optional().catch(undefined),
      utilization: z.number().optional().catch(undefined),
      resetsAt: z.number().optional().catch(undefined),
      unifiedWindows: z
        .record(
          z.string().max(200),
          z.object({
            utilization: z.number().optional().catch(undefined),
            resetsAt: z.number().optional().catch(undefined)
          })
        )
        .optional()
        .catch(undefined)
    })
  })
])
export type ClaudeStreamLine = z.infer<typeof claudeStreamLineSchema>

export const claudeAuthStatusSchema = z.object({
  loggedIn: z.boolean(),
  planTier: z.string().max(100).nullish(),
  subscriptionType: z.string().max(100).nullish()
})
