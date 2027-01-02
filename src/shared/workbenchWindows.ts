import { z } from 'zod'

export const MAIN_WINDOW_ID = 'main'
export const MAIN_WINDOW_NAME = 'Main Window'
export const DEFAULT_FLOATING_WINDOW_NAME = 'Floating Window'

export const workbenchWindowIdSchema = z.union([z.literal(MAIN_WINDOW_ID), z.uuid()])
export type WorkbenchWindowId = z.infer<typeof workbenchWindowIdSchema>

export const workbenchWindowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(400).max(16000),
  height: z.number().int().min(300).max(16000)
})
export type WorkbenchWindowBounds = z.infer<typeof workbenchWindowBoundsSchema>

export const workbenchWindowRequestSchema = z.object({
  id: z.uuid(),
  bounds: workbenchWindowBoundsSchema.optional()
})
export type WorkbenchWindowRequest = z.infer<typeof workbenchWindowRequestSchema>

export const workbenchWindowRecordKindSchema = z.enum([
  'inbox',
  'idea',
  'ideas',
  'project',
  'projectEditor',
  'workItem',
  'conversation',
  'supporting'
])

export const workbenchWindowRecordSchema = z
  .object({
    kind: workbenchWindowRecordKindSchema,
    entityId: z.string().max(256).nullable(),
    projectId: z.string().max(256).nullable().optional()
  })
  .strict()
export type WorkbenchWindowRecord = z.infer<typeof workbenchWindowRecordSchema>

export const workbenchWindowViewSchema = workbenchWindowRecordSchema
  .extend({
    title: z.string().min(1).max(500),
    active: z.boolean().optional()
  })
  .strict()
export type WorkbenchWindowView = z.infer<typeof workbenchWindowViewSchema>

export const workbenchWindowViewsReportSchema = z
  .object({
    views: z.array(workbenchWindowViewSchema).max(200)
  })
  .strict()
export type WorkbenchWindowViewsReport = z.infer<typeof workbenchWindowViewsReportSchema>

export const workbenchWindowSummarySchema = z
  .object({
    id: workbenchWindowIdSchema,
    name: z.string().min(1).max(500),
    isMain: z.boolean(),
    records: z.array(workbenchWindowRecordSchema)
  })
  .strict()
export type WorkbenchWindowSummary = z.infer<typeof workbenchWindowSummarySchema>

export const workbenchWindowReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(500) }).strict()
])
export type WorkbenchWindowReply = z.infer<typeof workbenchWindowReplySchema>

export const workbenchWindowListReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), windows: z.array(workbenchWindowSummarySchema) }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z.string().min(1).max(500),
      windows: z.array(workbenchWindowSummarySchema)
    })
    .strict()
])
export type WorkbenchWindowListReply = z.infer<typeof workbenchWindowListReplySchema>

export function formatWorkbenchWindowName(
  isMain: boolean,
  views: readonly Pick<WorkbenchWindowView, 'title' | 'active'>[]
): string {
  if (isMain) return MAIN_WINDOW_NAME
  if (!views.length) return DEFAULT_FLOATING_WINDOW_NAME
  const active = views.find((view) => view.active) ?? views[0]
  const title = active.title.trim() || DEFAULT_FLOATING_WINDOW_NAME
  const extra = views.length - 1
  return extra > 0 ? `${title} and ${extra} more` : title
}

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
  z.object({
    action: z.literal('return'),
    activeId: z.string().min(1),
    views: z.array(transferredViewSchema).min(1).max(10000)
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
  transferId: z.uuid().optional(),
  revision: z.number().int().nonnegative(),
  views: viewIdsSchema
})
export type ShownViews = z.infer<typeof shownViewsSchema>
export interface ViewsUpdate {
  transferId?: string
  activeId?: string
  discard?: boolean
  revision: number
  views: TransferredView[]
}

export interface WorkbenchWindowAPI {
  transfer: (request: ViewTransferRequest) => Promise<ViewTransferReply>
  confirmViews: (shown: ShownViews) => Promise<WorkbenchWindowReply>
  onViewsUpdated: (listener: (update: ViewsUpdate) => void) => () => void
  close: () => Promise<WorkbenchWindowReply>
  list: () => Promise<WorkbenchWindowListReply>
  focus: (id: WorkbenchWindowId) => Promise<WorkbenchWindowReply>
  reportViews: (report: WorkbenchWindowViewsReport) => Promise<WorkbenchWindowReply>
  onCloseRequested: (listener: () => void) => () => void
  onWindowsChanged: (listener: (windows: WorkbenchWindowSummary[]) => void) => () => void
}
