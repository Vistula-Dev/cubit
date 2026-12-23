import { z } from 'zod'

export const workbenchWindowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(400).max(16000),
  height: z.number().int().min(300).max(16000)
})
export const workbenchWindowRequestSchema = z.object({
  id: z.uuid(),
  bounds: workbenchWindowBoundsSchema.optional()
})
export type WorkbenchWindowRequest = z.infer<typeof workbenchWindowRequestSchema>
export const workbenchWindowReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(500) }).strict()
])
export type WorkbenchWindowReply = z.infer<typeof workbenchWindowReplySchema>
export interface WorkbenchWindowAPI {
  open: (request: WorkbenchWindowRequest) => Promise<WorkbenchWindowReply>
  close: () => Promise<WorkbenchWindowReply>
  onCloseRequested: (listener: () => void) => () => void
}
