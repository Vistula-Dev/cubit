import { z } from 'zod'
import { allowanceSchema } from '../../shared/providers.ts'
import type { rateLimitsUpdatedSchema } from './allowance.ts'
import type { CompactionUpdated } from './threadContext.ts'
import packageJson from '../../../package.json' with { type: 'json' }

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
export const codexInitializeParams = {
  clientInfo: { name: 'cubit', title: 'Cubit', version: packageJson.version },
  capabilities: { experimentalApi: true, requestAttestation: false }
} as const
export const loginStartSchema = z.object({
  type: z.literal('chatgpt'),
  loginId: z.string().min(1).max(200),
  authUrl: z
    .url()
    .max(4096)
    .refine((value) => new URL(value).protocol === 'https:')
})
export const threadStartSchema = z.object({
  thread: z.object({
    id: z.string().min(1).max(200),
    cwd: z.string().max(4096).nullish(),
    model: z.string().min(1).max(200).nullish(),
    modelProvider: z.string().min(1).max(200).nullish()
  })
})
export const threadItemsSchema = z.object({
  thread: z.object({
    turns: z.array(z.object({ items: z.array(z.unknown()).max(10_000) })).max(10_000)
  })
})
export const featuresSchema = z.object({
  data: z.array(z.object({ name: z.string(), enabled: z.boolean(), stage: z.string() })),
  nextCursor: z.string().nullable().optional()
})
export const installedPluginSchema = z.object({
  plugin: z.object({ summary: z.object({ installed: z.boolean(), enabled: z.boolean() }) })
})
const turnStatusSchema = z.enum(['completed', 'interrupted', 'failed', 'inProgress'])
export type FinishedTurnStatus = Exclude<z.infer<typeof turnStatusSchema>, 'inProgress'>
const turnErrorSchema = z
  .object({ message: z.string().min(1).max(10_000) })
  .nullable()
  .optional()

export const turnStartSchema = z.object({
  turn: z.object({
    id: z.string().min(1).max(200),
    status: turnStatusSchema,
    error: turnErrorSchema
  })
})
export const emptyResultSchema = z.object({}).strict()
const runIdsSchema = z.object({
  threadId: z.string().min(1).max(200),
  turnId: z.string().min(1).max(200)
})
const itemStatusSchema = z.enum(['inProgress', 'completed', 'failed', 'declined'])
export type RuntimeItemStatus = z.infer<typeof itemStatusSchema>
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
export type RuntimeCommandAction = z.infer<typeof commandActionSchema>
const commandExecutionSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.literal('commandExecution'),
  command: z.string().max(10_000),
  cwd: z.string().max(4096),
  status: itemStatusSchema,
  commandActions: z.array(commandActionSchema).max(100)
})
export type RuntimeCommandExecution = z.infer<typeof commandExecutionSchema>
const readOnlyCommandExecutionSchema = commandExecutionSchema.extend({
  // Codex inspection evidence uses the completed command even if its display actions are absent or unrecognized.
  commandActions: commandExecutionSchema.shape.commandActions.optional().catch(undefined),
  exitCode: z.number().int().nullish()
})
export type ReadOnlyCommandExecution = z.infer<typeof readOnlyCommandExecutionSchema>
export const readOnlyRunMessageSchema = z.union([
  z.object({
    method: z.literal('item/completed'),
    params: runIdsSchema.extend({
      item: z.union([
        readOnlyCommandExecutionSchema,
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
        status: turnStatusSchema,
        error: turnErrorSchema
      })
    })
  }),
  z.object({
    method: z.literal('error'),
    params: runIdsSchema.extend({
      error: z.object({ message: z.string().min(1).max(10_000) }),
      willRetry: z.boolean()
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
const commandItemSchema = z.object({
  type: z.literal('commandExecution'),
  id: z.string().min(1).max(200),
  command: z.string().max(100_000),
  cwd: z.string().max(4096).nullish(),
  commandActions: z.array(commandActionSchema).max(100).nullish(),
  status: itemStatusSchema,
  aggregatedOutput: z.string().max(1_000_000).nullish(),
  exitCode: z.number().int().nullable().optional()
})
const fileChangeItemSchema = z.object({
  type: z.literal('fileChange'),
  id: z.string().min(1).max(200),
  status: itemStatusSchema,
  changes: z.array(
    z.object({
      path: z.string().max(10_000),
      kind: z.object({
        type: z.string().max(100),
        move_path: z.string().max(10_000).nullish()
      }),
      diff: z.string().max(1_000_000).optional()
    })
  )
})
const toolItemSchema = z.union([
  z.object({
    type: z.literal('mcpToolCall'),
    id: z.string().min(1).max(200),
    server: z.string().max(200),
    tool: z.string().max(200),
    status: itemStatusSchema,
    arguments: z.unknown(),
    result: z.unknown().optional(),
    error: z.object({ message: z.string().max(10_000) }).nullish()
  }),
  z.object({
    type: z.literal('dynamicToolCall'),
    id: z.string().min(1).max(200),
    namespace: z.string().max(200).nullish(),
    tool: z.string().max(200),
    status: itemStatusSchema,
    arguments: z.unknown(),
    contentItems: z.unknown().optional(),
    success: z.boolean().nullable().optional()
  })
])
const reasoningItemSchema = z.object({
  type: z.literal('reasoning'),
  id: z.string().min(1).max(200),
  summary: z.array(z.string().max(100_000)).max(1000)
})
export const activityItemSchema = z.union([
  commandItemSchema,
  fileChangeItemSchema,
  toolItemSchema,
  reasoningItemSchema
])
export type RuntimeActivityItem = z.infer<typeof activityItemSchema>
export const runtimeMessageSchema = z.discriminatedUnion('method', [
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
        status: turnStatusSchema,
        // An unusable reason must not keep the Turn from ending.
        error: z.object({ message: z.string() }).nullish().catch(null)
      })
    })
  }),
  z.object({
    method: z.enum(['item/started', 'item/completed']),
    params: runIdsSchema.extend({
      item: z.union([
        activityItemSchema,
        z.object({
          type: z.literal('webSearch'),
          id: z.string().min(1).max(200),
          results: z.array(z.unknown()).max(1000).nullish()
        }),
        z.object({
          type: z.literal('agentMessage'),
          id: z.string().min(1).max(200),
          text: z.string().max(1_000_000),
          phase: z.enum(['commentary', 'final_answer']).nullish()
        }),
        z.object({
          type: z.literal('plan'),
          id: z.string().min(1).max(200),
          text: z.string().max(1_000_000)
        })
      ])
    })
  }),
  z.object({
    method: z.literal('item/commandExecution/outputDelta'),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      delta: z.string().min(1).max(100_000)
    })
  }),
  z.object({
    method: z.literal('item/mcpToolCall/progress'),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      message: z.string().max(100_000)
    })
  }),
  z.object({
    method: z.literal('item/reasoning/summaryTextDelta'),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      delta: z.string().min(1).max(100_000),
      summaryIndex: z.number().int().nonnegative()
    })
  }),
  z.object({
    method: z.literal('error'),
    params: runIdsSchema.extend({
      error: z.object({ message: z.string().min(1).max(10_000) }),
      willRetry: z.boolean()
    })
  }),
  z.object({
    method: z.literal('mcpServer/elicitation/request'),
    id: z.union([z.number().int(), z.string().max(200)]),
    params: z.object({
      threadId: z.string().min(1).max(200),
      turnId: z.string().min(1).max(200).nullable().optional(),
      message: z.string().max(10_000)
    })
  }),
  z.object({
    method: z.enum([
      'item/commandExecution/requestApproval',
      'item/fileChange/requestApproval',
      'item/permissions/requestApproval',
      'item/tool/requestUserInput'
    ]),
    id: z.union([z.number().int(), z.string().max(200)]),
    params: runIdsSchema.extend({
      itemId: z.string().min(1).max(200),
      reason: z.string().max(10_000).nullish(),
      /** A directory outside the workspace that a file change asks to write to. */
      grantRoot: z.string().max(4096).nullish(),
      questions: z.unknown().optional(),
      command: z.string().max(100_000).nullish(),
      cwd: z.string().max(4096).nullable().optional(),
      commandActions: z.array(commandActionSchema).max(100).nullable().optional(),
      permissions: z
        .object({
          fileSystem: z
            .object({
              read: z.array(z.string().max(4096)).max(1000).nullish(),
              write: z.array(z.string().max(4096)).max(1000).nullish()
            })
            .nullish()
        })
        .nullish()
    })
  })
])
type RuntimeMessage = z.infer<typeof runtimeMessageSchema>
type CommandItem = Extract<RuntimeActivityItem, { type: 'commandExecution' }>

/** An activity item as adapters send it; conversations and read-only runs each read a part. */
export type EmittedActivityItem =
  Exclude<RuntimeActivityItem, CommandItem> | (CommandItem & RuntimeCommandExecution)

/** What an adapter may report to Cubit about its runtime. */
export type EmittedRuntimeMessage =
  RuntimeMessage | CompactionUpdated | z.infer<typeof rateLimitsUpdatedSchema>

type WithoutTurnIds<Message> = Message extends { params: infer Params }
  ? Omit<Message, 'params'> & { params: Omit<Params, 'threadId' | 'turnId'> }
  : never

/** A message about the current Turn, before the adapter adds the Thread and Turn ids. */
export type TurnNotification = WithoutTurnIds<
  Exclude<RuntimeMessage, { method: 'turn/completed' | 'mcpServer/elicitation/request' }>
>

export const accountSchema = z.object({
  account: z.object({ type: z.string(), planType: z.string().max(100).nullish() }).nullable(),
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
        defaultReasoningEffort: z.string().min(1).max(100).nullable().optional(),
        isDefault: z.boolean().optional(),
        inputModalities: z.array(z.string().max(100)).max(100).optional()
      })
    )
    .max(1000),
  nextCursor: z.string().max(1000).nullable().optional()
})
const runtimeSkillSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1_000),
  path: z.string().min(1).max(4096),
  scope: z.string().min(1).max(200).optional(),
  enabled: z.boolean(),
  userInvocable: z.boolean().optional()
})
export type RuntimeSkill = z.infer<typeof runtimeSkillSchema>
export const skillsListSchema = z.object({
  data: z.array(
    z.object({
      cwd: z.string().max(4096),
      skills: z.array(runtimeSkillSchema),
      errors: z.array(z.unknown())
    })
  )
})
export { allowanceSchema }
