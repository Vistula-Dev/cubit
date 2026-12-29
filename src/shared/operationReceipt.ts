import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

export const operationKindSchema = z.enum([
  'push',
  'createPullRequest',
  'merge',
  'createTask',
  'editTask',
  'comment'
])
export type OperationKind = z.infer<typeof operationKindSchema>

/**
 * - `saved`: kept on this computer and not sent yet
 * - `requested`: sent, without an answer yet
 * - `confirmed`: the service showed the result
 * - `failed`: surely not done, so it may be sent again
 * - `unknown`: sent, but the answer was lost. Only a check can tell whether it was done.
 */
export const operationStateSchema = z.enum(['saved', 'requested', 'confirmed', 'failed', 'unknown'])
export type OperationState = z.infer<typeof operationStateSchema>

export const operationRemoteSchema = z
  .object({
    label: z.string().min(1).max(500),
    url: z.url({ protocol: /^https$/ }).refine((value) => {
      const { username, password } = new URL(value)
      return !username && !password
    }, 'The address must not contain credentials.')
  })
  .strict()
export type OperationRemote = z.infer<typeof operationRemoteSchema>

/** What a push sends, so that a later check or retry concerns the same commit. */
export const operationPushSchema = z
  .object({
    repositoryId: z.number().int().positive(),
    branch: z.string().min(1).max(255),
    commit: z.string().regex(/^[0-9a-f]{40,64}$/),
    /** How many commits were new on GitHub, or null while that was not counted. */
    commits: z.number().int().nonnegative().nullable(),
    /** Whether it publishes a new branch and must leave an existing one unchanged. */
    createsBranch: z.boolean(),
    /** Whether the user confirmed to publish without a Review. */
    skipReview: z.boolean()
  })
  .strict()
export type OperationPush = z.infer<typeof operationPushSchema>

/** What Cubit knows about one write to a remote service. */
export const operationReceiptSchema = z
  .object({
    id: z.uuid(),
    kind: operationKindSchema,
    effect: z.enum(['create', 'edit']),
    projectId: z.uuid(),
    workItemId: z.uuid().nullable(),
    /** Where the write goes, for the user, such as "Backend list". */
    destination: z.string().min(1).max(500),
    state: operationStateSchema,
    savedAt: z.iso.datetime(),
    requestedAt: z.iso.datetime().nullable(),
    confirmedAt: z.iso.datetime().nullable(),
    error: z.string().min(1).max(300).nullable(),
    remote: operationRemoteSchema.nullable(),
    /** Only for a push. */
    push: operationPushSchema.optional()
  })
  .strict()
export type OperationReceipt = z.infer<typeof operationReceiptSchema>

const operationFilterSchema = z
  .object({ projectId: z.uuid().optional(), workItemId: z.uuid().optional() })
  .strict()
export type OperationFilter = z.infer<typeof operationFilterSchema>

export const operationRequestSchema = z.discriminatedUnion('action', [
  operationFilterSchema.extend({ action: z.literal('list') }),
  z.object({ action: z.literal('check'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('retry'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('dismiss'), id: z.uuid() }).strict()
])
export type OperationRequest = z.infer<typeof operationRequestSchema>

const operationReplies = {
  success: {},
  failure: {},
  actions: {
    list: { receipts: z.array(operationReceiptSchema) },
    check: { receipt: operationReceiptSchema },
    retry: { receipt: operationReceiptSchema },
    dismiss: {}
  }
} satisfies ReplyContract
export type OperationReply<Action extends OperationRequest['action'] = OperationRequest['action']> =
  ActionReply<typeof operationReplies, Action>
export function operationReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof operationReplies, Request['action']>> {
  return replySchemaFor(operationReplies, request)
}

export interface OperationsChangedEvent {
  receipts: OperationReceipt[]
}

export interface OperationsAPI {
  request: <Request extends OperationRequest>(
    input: Request
  ) => Promise<OperationReply<Request['action']>>
  /** Receives every receipt after each change. */
  onChanged: (listener: (event: OperationsChangedEvent) => void) => () => void
}
