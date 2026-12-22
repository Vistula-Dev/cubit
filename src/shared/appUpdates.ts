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

/** Every reply says what the updater does now, also when the request was refused. */
export const appUpdateReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), state: appUpdateStateSchema }).strict(),
  z
    .object({ ok: z.literal(false), error: z.string().max(500), state: appUpdateStateSchema })
    .strict()
])
export type AppUpdateReply = z.infer<typeof appUpdateReplySchema>

export interface AppUpdatesAPI {
  request: (request: AppUpdateRequest) => Promise<AppUpdateReply>
  onState: (listener: (state: AppUpdateState) => void) => () => void
}
