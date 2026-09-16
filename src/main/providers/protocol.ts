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
export const threadStartSchema = z.object({ thread: z.object({ id: z.string().min(1).max(200) }) })
export const turnStartSchema = z.object({
  turn: z.object({
    id: z.string().min(1).max(200),
    status: z.enum(['completed', 'interrupted', 'failed', 'inProgress'])
  })
})
export const emptyResultSchema = z.object({}).strict()
const runIdsSchema = z.object({
  threadId: z.string().min(1).max(200),
  turnId: z.string().min(1).max(200)
})
const commandActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('read'),
    command: z.string().max(10_000),
    name: z.string().max(1_000),
    path: z.string().max(4096)
  }),
  z.object({
    type: z.literal('listFiles'),
    command: z.string().max(10_000),
    path: z.string().max(4096).nullable().optional()
  }),
  z.object({
    type: z.literal('search'),
    command: z.string().max(10_000),
    path: z.string().max(4096).nullable().optional(),
    query: z.string().max(10_000).nullable().optional()
  }),
  z.object({ type: z.literal('unknown'), command: z.string().max(10_000) })
])
const commandExecutionSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.literal('commandExecution'),
  command: z.string().max(10_000),
  cwd: z.string().max(4096),
  status: z.enum(['inProgress', 'completed', 'failed', 'declined']),
  commandActions: z.array(commandActionSchema).max(100)
})
export type CodexCommandExecution = z.infer<typeof commandExecutionSchema>
export const codexAgentRunMessageSchema = z.union([
  z.object({
    method: z.literal('item/completed'),
    params: runIdsSchema.extend({
      item: z.union([
        commandExecutionSchema,
        z.object({
          id: z.string().min(1).max(200),
          type: z.literal('agentMessage'),
          text: z.string().max(100_000)
        })
      ])
    })
  }),
  z.object({
    method: z.literal('turn/completed'),
    params: z.object({
      threadId: z.string().min(1).max(200),
      turn: z.object({
        id: z.string().min(1).max(200),
        status: z.enum(['completed', 'interrupted', 'failed', 'inProgress'])
      })
    })
  }),
  z.object({
    method: z.literal('item/commandExecution/requestApproval'),
    id: z.union([z.number().int(), z.string()]),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      cwd: z.string().max(4096).nullable().optional(),
      commandActions: z.array(commandActionSchema).max(100).nullable().optional()
    })
  }),
  z.object({
    method: z.enum(['item/fileChange/requestApproval', 'item/permissions/requestApproval']),
    id: z.union([z.number().int(), z.string()]),
    params: runIdsSchema.extend({ itemId: z.string().min(1).max(200) })
  })
])
export const codexConversationMessageSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('item/agentMessage/delta'),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      delta: z.string().min(1).max(100_000)
    })
  }),
  z.object({
    method: z.literal('turn/completed'),
    params: z.object({
      threadId: z.string().min(1).max(200),
      turn: z.object({
        id: z.string().min(1).max(200),
        status: z.enum(['completed', 'interrupted', 'failed', 'inProgress']),
        error: z.unknown().nullable().optional()
      })
    })
  }),
  z.object({
    method: z.enum([
      'item/commandExecution/requestApproval',
      'item/fileChange/requestApproval',
      'item/permissions/requestApproval'
    ]),
    id: z.union([z.number().int(), z.string()]),
    params: runIdsSchema.extend({ itemId: z.string().min(1).max(200) })
  })
])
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
export const lmStudioModelsSchema = z.object({
  models: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        display_name: z.string().min(1).max(200),
        type: z.string().max(100),
        max_context_length: z.number().int().positive().max(10_000_000).optional(),
        loaded_instances: z
          .array(
            z.object({
              config: z.object({
                context_length: z.number().int().positive().max(10_000_000).optional()
              })
            })
          )
          .optional(),
        capabilities: z
          .object({
            trained_for_tool_use: z.boolean().optional(),
            reasoning: z.unknown().optional()
          })
          .optional()
      })
    )
    .max(10000)
})
export { allowanceSchema }
