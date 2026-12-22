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
export interface WorkspaceWindowAPI {
  open: (request: WorkspaceWindowRequest) => Promise<void>
  close: () => Promise<void>
  onCloseRequested: (listener: () => void) => () => void
  onProjectsChanged: (listener: (reply: ProjectReply) => void) => () => void
}
