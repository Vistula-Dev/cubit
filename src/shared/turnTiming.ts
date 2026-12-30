import { z } from 'zod'

export const turnTimingSchema = z
  .object({ elapsedMs: z.number().nonnegative(), runningSince: z.number().nullable() })
  .strict()
export type TurnTiming = z.infer<typeof turnTimingSchema>

export function elapsedWork(timing: TurnTiming, now = Date.now()): number {
  return (
    timing.elapsedMs + (timing.runningSince === null ? 0 : Math.max(0, now - timing.runningSince))
  )
}
