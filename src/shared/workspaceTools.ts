import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { changedFileSchema, changeSetSchema } from './workItems/changeSet.ts'

const context = { projectId: z.uuid(), workItemId: z.uuid().nullable() }
const diffScopeSchema = z.enum(['unstaged', 'staged', 'branch'])
export type DiffScope = z.infer<typeof diffScopeSchema>
export const workspaceToolRequestSchema = z.discriminatedUnion('action', [
  z.object({ ...context, action: z.literal('files'), path: z.string().max(4096) }).strict(),
  z.object({ ...context, action: z.literal('read'), path: z.string().min(1).max(4096) }).strict(),
  z
    .object({
      ...context,
      action: z.literal('changes'),
      scope: diffScopeSchema,
      /** Set when the user asked for this check, so that a lasting failure is reported again. */
      retry: z.boolean()
    })
    .strict(),
  z
    .object({
      ...context,
      action: z.literal('fileDiff'),
      scope: diffScopeSchema,
      path: changedFileSchema.shape.path,
      previousPath: changedFileSchema.shape.previousPath
    })
    .strict()
])
export type WorkspaceToolRequest = z.infer<typeof workspaceToolRequestSchema>
const workspaceFileSchema = z
  .object({ name: z.string(), path: z.string(), directory: z.boolean() })
  .strict()
export type WorkspaceFile = z.infer<typeof workspaceFileSchema>
const workspaceFileChangeSchema = changedFileSchema
  .pick({ path: true, previousPath: true })
  .extend({
    /** Changes whenever the content of the file does. */
    id: changeSetSchema.shape.id,
    kind: z.enum([...changedFileSchema.shape.kind.options, 'conflicted']),
    /** Null for a binary file, or if counting took too long. */
    added: z.number().int().nonnegative().nullable(),
    removed: z.number().int().nonnegative().nullable()
  })
export type WorkspaceFileChange = z.infer<typeof workspaceFileChangeSchema>
const workspaceFileContentSchema = z.discriminatedUnion('shown', [
  z.object({ shown: z.literal(true), text: z.string() }).strict(),
  /** The diff is too long to show. The size is that of the file. */
  z.object({ shown: z.literal(false), sizeBytes: z.number().int().nonnegative() }).strict()
])
export type WorkspaceFileContent = z.infer<typeof workspaceFileContentSchema>
const workspaceToolReplies = {
  success: {},
  failure: {},
  actions: {
    files: { files: z.array(workspaceFileSchema) },
    read: { text: z.string() },
    changes: {
      /** Changes whenever one of the files does. */
      id: changeSetSchema.shape.id,
      files: z.array(workspaceFileChangeSchema),
      readAt: z.iso.datetime()
    },
    fileDiff: { content: workspaceFileContentSchema }
  }
} satisfies ReplyContract
export type WorkspaceToolReply<
  Action extends WorkspaceToolRequest['action'] = WorkspaceToolRequest['action']
> = ActionReply<typeof workspaceToolReplies, Action>
export function workspaceToolReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof workspaceToolReplies, Request['action']>> {
  return replySchemaFor(workspaceToolReplies, request)
}
export interface WorkspaceToolsAPI {
  request: <Request extends WorkspaceToolRequest>(
    request: Request
  ) => Promise<WorkspaceToolReply<Request['action']>>
}
