import { z } from 'zod'

// Agent Client Protocol v1 messages that `opencode acp` sends, as far as Cubit reads them.
const id = z.string().min(1).max(500)
const record = z.record(z.string(), z.unknown())

export const acpInitializeSchema = z.object({
  agentInfo: z
    .object({ version: z.string().max(200) })
    .partial()
    .optional()
})
export const acpSessionSchema = z.object({ sessionId: id })
export const acpPromptResultSchema = z.object({ stopReason: z.string().max(100) })
export const acpEmptySchema = z.unknown()

const location = z.object({ path: z.string().max(4096) })
export const acpToolCallSchema = z.object({
  sessionUpdate: z.enum(['tool_call', 'tool_call_update']),
  toolCallId: id,
  title: z.string().max(10_000).nullish(),
  kind: z.string().max(100).nullish(),
  status: z.enum(['pending', 'in_progress', 'completed', 'failed']).nullish(),
  rawInput: record.nullish(),
  rawOutput: z.unknown().optional(),
  content: z.array(z.unknown()).nullish(),
  locations: z.array(location).nullish()
})
export type AcpToolCall = z.infer<typeof acpToolCallSchema>

export const acpChunkSchema = z.object({
  sessionUpdate: z.enum(['agent_message_chunk', 'agent_thought_chunk']),
  messageId: id.nullish(),
  content: z.object({ type: z.string(), text: z.string().optional() })
})

export const acpSessionUpdateSchema = z.object({
  method: z.literal('session/update'),
  params: z.object({ sessionId: id, update: z.object({ sessionUpdate: z.string() }).loose() })
})

export const acpPermissionRequestSchema = z.object({
  method: z.literal('session/request_permission'),
  id: z.union([z.number().int(), z.string()]),
  params: z.object({
    sessionId: id,
    toolCall: z.object({
      toolCallId: id,
      title: z.string().max(10_000).nullish(),
      kind: z.string().max(100).nullish(),
      rawInput: record.nullish(),
      locations: z.array(location).nullish()
    }),
    options: z.array(z.object({ optionId: z.string().max(200), kind: z.string().max(100) })).max(20)
  })
})
export type AcpPermissionRequest = z.infer<typeof acpPermissionRequestSchema>
