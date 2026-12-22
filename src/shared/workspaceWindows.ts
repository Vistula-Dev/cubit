import { z } from 'zod'
import type { ProjectReply } from './projects.ts'

export const workspaceWindowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(400).max(16000),
  height: z.number().int().min(300).max(16000)
})
export const workspaceWindowRequestSchema = z.object({
  id: z.uuid(),
  bounds: workspaceWindowBoundsSchema.optional()
})
export type WorkspaceWindowRequest = z.infer<typeof workspaceWindowRequestSchema>
export const workspaceWindowReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(500) }).strict()
])
export type WorkspaceWindowReply = z.infer<typeof workspaceWindowReplySchema>
export interface WorkspaceWindowAPI {
  open: (request: WorkspaceWindowRequest) => Promise<WorkspaceWindowReply>
  close: () => Promise<WorkspaceWindowReply>
  onCloseRequested: (listener: () => void) => () => void
  onProjectsChanged: (listener: (reply: ProjectReply<'state'>) => void) => () => void
}
