import { z } from 'zod'

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).max(200),
    description: z.string().max(100_000),
    color: z.string().min(1).max(200),
    repositoryLocation: z.string().min(1).max(4096)
  })
  .strict()
export type ProjectData = z.infer<typeof projectSchema>

export const projectRequestSchema = z.discriminatedUnion('action', [
  projectSchema
    .omit({ id: true })
    .extend({ action: z.literal('create') })
    .strict()
])
export type ProjectRequest = z.infer<typeof projectRequestSchema>

export const projectReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), project: projectSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(300) }).strict()
])
export type ProjectReply = z.infer<typeof projectReplySchema>

export interface ProjectAPI {
  request: (request: ProjectRequest) => Promise<ProjectReply>
}
