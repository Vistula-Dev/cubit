import { z } from 'zod'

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
export const editingRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('command'),
      command: z.enum(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
    })
    .strict(),
  /** Without an index, the menu closes and nothing runs. */
  z
    .object({
      action: z.literal('menu'),
      menuId: z.uuid(),
      index: z.number().int().nonnegative().optional()
    })
    .strict()
])
export type EditingRequest = z.infer<typeof editingRequestSchema>
export type EditCommand = Extract<EditingRequest, { action: 'command' }>['command']
export type ContextMenuChoice = Extract<EditingRequest, { action: 'menu' }>
export interface EditingAPI {
  /** Rejects when the request is invalid or its command could not run. */
  execute: (request: EditingRequest) => Promise<void>
  onContextMenu: (listener: (menu: TextContextMenu | null) => void) => () => void
}
