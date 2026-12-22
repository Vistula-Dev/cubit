import { z } from 'zod'

export const appUpdateStateSchema = z
  .object({
    status: z.enum(['disabled', 'idle', 'checking', 'downloading', 'downloaded', 'error']),
    currentVersion: z.string().max(200),
    version: z.string().max(200).nullable(),
    percent: z.number().min(0).max(100).nullable(),
    message: z.string().max(300).nullable(),
    checkedAt: z.string().nullable()
  })
  .strict()
export type AppUpdateState = z.infer<typeof appUpdateStateSchema>

export const appUpdateRequestSchema = z
  .object({ action: z.enum(['state', 'check', 'install']) })
  .strict()
export type AppUpdateRequest = z.infer<typeof appUpdateRequestSchema>

export interface AppUpdatesAPI {
  request: (request: AppUpdateRequest) => Promise<AppUpdateState>
  onState: (listener: (state: AppUpdateState) => void) => () => void
}
