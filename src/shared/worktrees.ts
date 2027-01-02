import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

export const worktreeStateSchema = z.enum([
  'ready',
  /** Recorded, but not on disk. */
  'missing',
  /** On disk without a Work Item. */
  'unrecorded',
  /** Could not be read. */
  'unavailable'
])
export type WorktreeState = z.infer<typeof worktreeStateSchema>

/** Why a worktree must not be removed. Any of them, `unknown` included, protects it. */
export const worktreeProtectionSchema = z.enum([
  'uncommittedFiles',
  'openTerminal',
  'workingAgent',
  /** Something that could protect it could not be read. */
  'unknown'
])
export type WorktreeProtection = z.infer<typeof worktreeProtectionSchema>

export const worktreeSchema = z
  .object({
    path: z.string(),
    /** Null for a leftover folder that belongs to no known Project. */
    projectId: z.uuid().nullable(),
    workItemId: z.uuid().nullable(),
    branch: z.string().nullable(),
    state: worktreeStateSchema,
    /** Null until measured with the `size` action. */
    sizeBytes: z.number().int().nonnegative().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
    protections: z.array(worktreeProtectionSchema)
  })
  .strict()
export type Worktree = z.infer<typeof worktreeSchema>

export const worktreeRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('size'), path: z.string().min(1).max(4096) }).strict()
])
export type WorktreeRequest = z.infer<typeof worktreeRequestSchema>

const worktreeReplies = {
  success: {},
  failure: {},
  actions: {
    list: { worktrees: z.array(worktreeSchema) },
    size: { sizeBytes: worktreeSchema.shape.sizeBytes }
  }
} satisfies ReplyContract
export type WorktreeReply<Action extends WorktreeRequest['action'] = WorktreeRequest['action']> =
  ActionReply<typeof worktreeReplies, Action>
export function worktreeReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof worktreeReplies, Request['action']>> {
  return replySchemaFor(worktreeReplies, request)
}

export interface WorktreesAPI {
  request: <Request extends WorktreeRequest>(
    request: Request
  ) => Promise<WorktreeReply<Request['action']>>
}
