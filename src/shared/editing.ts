import { z } from 'zod'

export const editActionSchema = z.enum(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
export type EditAction = z.infer<typeof editActionSchema>
export const textContextMenuSchema = z.object({
  id: z.uuid(),
  x: z.number(),
  y: z.number(),
  items: z.array(
    z.union([
      z.object({ type: z.literal('separator') }),
      z.object({ type: z.literal('action'), label: z.string(), enabled: z.boolean() })
    ])
  )
})
export type TextContextMenu = z.infer<typeof textContextMenuSchema>
export const contextMenuActionSchema = z
  .object({
    menuId: z.uuid(),
    index: z.number().int().nonnegative().optional()
  })
  .strict()
export type ContextMenuAction = z.infer<typeof contextMenuActionSchema>
export const editingRequestSchema = z.union([editActionSchema, contextMenuActionSchema])
export interface EditingAPI {
  execute: (action: EditAction | ContextMenuAction) => Promise<void>
  onContextMenu: (listener: (menu: TextContextMenu | null) => void) => () => void
}
