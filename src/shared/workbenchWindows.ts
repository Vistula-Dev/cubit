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

const transferTarget = { transferId: z.uuid() }
const viewIdsSchema = z.array(z.string().min(1)).max(10_000)
/** A tab as its window saves it. Only the renderer knows the rest of its shape. */
export interface TransferredView {
  id: string
}
const transferredViewSchema: z.ZodType<TransferredView> = z.looseObject({ id: z.string().min(1) })

export const viewTransferRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    window: workbenchWindowRequestSchema,
    views: viewIdsSchema.min(1),
    copy: z.boolean()
  }),
  /** Answers once the destination shows the views. */
  z.object({ action: z.literal('wait'), ...transferTarget }),
  /** Sends views that changed since, and answers once the destination shows them. */
  z.object({
    action: z.literal('update'),
    ...transferTarget,
    views: z.array(transferredViewSchema).min(1)
  }),
  z.object({ action: z.literal('complete'), ...transferTarget }),
  z.object({ action: z.literal('cancel'), ...transferTarget })
])
export type ViewTransferRequest = z.infer<typeof viewTransferRequestSchema>
export type ViewTransferReply = { ok: true; transferId: string } | { ok: false; error: string }

/** The destination's answer that it shows the views of this revision. */
export const shownViewsSchema = z.object({
  revision: z.number().int().nonnegative(),
  views: viewIdsSchema
})
export type ShownViews = z.infer<typeof shownViewsSchema>
export interface ViewsUpdate {
  revision: number
  views: TransferredView[]
}

export interface WorkbenchWindowAPI {
  transfer: (request: ViewTransferRequest) => Promise<ViewTransferReply>
  confirmViews: (shown: ShownViews) => Promise<WorkbenchWindowReply>
  onViewsUpdated: (listener: (update: ViewsUpdate) => void) => () => void
  close: () => Promise<WorkbenchWindowReply>
  onCloseRequested: (listener: () => void) => () => void
}
