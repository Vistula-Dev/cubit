import { z } from 'zod'

export const editActionSchema = z.enum(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
export type EditAction = z.infer<typeof editActionSchema>
export interface EditingAPI {
  execute: (action: EditAction) => Promise<void>
}
