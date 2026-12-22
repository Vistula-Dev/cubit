import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

const context = { projectId: z.uuid(), workItemId: z.uuid().nullable() }
export const workspaceToolRequestSchema = z.discriminatedUnion('action', [
  z.object({ ...context, action: z.literal('files'), path: z.string().max(4096) }).strict(),
  z.object({ ...context, action: z.literal('read'), path: z.string().min(1).max(4096) }).strict(),
  z
    .object({
      ...context,
      action: z.literal('diff'),
      scope: z.enum(['unstaged', 'staged', 'branch'])
    })
    .strict()
])
export type WorkspaceToolRequest = z.infer<typeof workspaceToolRequestSchema>
export type DiffScope = Extract<WorkspaceToolRequest, { action: 'diff' }>['scope']
const workspaceFileSchema = z
  .object({ name: z.string(), path: z.string(), directory: z.boolean() })
  .strict()
export type WorkspaceFile = z.infer<typeof workspaceFileSchema>
const workspaceToolReplies = {
  success: {},
  failure: {},
  actions: {
    files: { files: z.array(workspaceFileSchema) },
    read: { text: z.string() },
    diff: { text: z.string() }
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
