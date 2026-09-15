import { z } from 'zod'
import { allowanceSchema } from '../../shared/providers.ts'

export const rpcMessageSchema = z.union([
  z
    .object({ id: z.number().int().nonnegative(), result: z.unknown() })
    .refine((v) => 'result' in v),
  z.object({
    id: z.union([z.number().int(), z.string()]).nullable(),
    error: z.object({ code: z.number().int(), message: z.string() })
  }),
  z.object({
    method: z.string().max(200),
    params: z.unknown().optional(),
    id: z.union([z.number().int(), z.string()]).optional()
  })
])
export const initializeSchema = z.object({ userAgent: z.string().max(1000) })
export const accountSchema = z.object({
  account: z.object({ type: z.string() }).nullable(),
  requiresOpenaiAuth: z.boolean()
})
export const modelsPageSchema = z.object({
  data: z
    .array(
      z.object({
        model: z.string().min(1).max(200),
        displayName: z.string().min(1).max(200),
        supportedReasoningEfforts: z.array(
          z.object({ reasoningEffort: z.string().min(1).max(100) })
        ),
        defaultReasoningEffort: z.string().min(1).max(100).nullable().optional()
      })
    )
    .max(1000),
  nextCursor: z.string().max(1000).nullable().optional()
})
export const ollamaVersionSchema = z.object({ version: z.string().max(200) })
export const ollamaModelsSchema = z.object({
  models: z.array(z.object({ name: z.string().min(1).max(200) })).max(1000)
})
export const ollamaShowSchema = z.object({
  capabilities: z.array(z.string()).optional(),
  model_info: z.record(z.string(), z.unknown()).optional(),
  system: z.string().max(100_000).optional()
})
export const ollamaChatSchema = z.object({
  message: z.object({ content: z.string().max(100_000) }),
  done: z.literal(true)
})
export const lmStudioModelsSchema = z.object({
  models: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        display_name: z.string().min(1).max(200),
        type: z.string().max(100)
      })
    )
    .max(10000)
})
export const lmStudioChatSchema = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().max(100_000) }) }))
    .min(1)
    .max(100)
})
export { allowanceSchema }
