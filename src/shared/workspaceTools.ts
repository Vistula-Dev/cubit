import { z } from 'zod'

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
    .strict(),
  z.object({ ...context, action: z.literal('pullRequest') }).strict()
])
export type WorkspaceToolRequest = z.infer<typeof workspaceToolRequestSchema>
export const workspaceToolReplySchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      files: z
        .array(z.object({ name: z.string(), path: z.string(), directory: z.boolean() }).strict())
        .optional(),
      text: z.string().optional(),
      pullRequest: z
        .object({
          title: z.string(),
          url: z.url(),
          state: z.string(),
          number: z.number(),
          headRefName: z.string(),
          baseRefName: z.string(),
          isDraft: z.boolean()
        })
        .strict()
        .optional()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: z.string() }).strict()
])
export type WorkspaceToolReply = z.infer<typeof workspaceToolReplySchema>
export interface WorkspaceToolsAPI {
  request: (request: WorkspaceToolRequest) => Promise<WorkspaceToolReply>
}
