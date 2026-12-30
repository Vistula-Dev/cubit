import { z } from 'zod'
import type { WorkItemTimelineEntry } from './workItemTimeline.ts'

export const savedVersionTriggerSchema = z.enum(['turnFinished', 'user'])
export type SavedVersionTrigger = z.infer<typeof savedVersionTriggerSchema>

export const savedVersionSchema = z
  .object({
    number: z.number().int().positive(),
    commit: z.string().regex(/^[0-9a-f]{40,64}$/),
    message: z.string().min(1).max(10_000),
    runId: z.uuid(),
    conversationId: z.uuid(),
    turnId: z.uuid(),
    files: z.array(z.string().min(1).max(4096)).max(100_000),
    savedAt: z.iso.datetime(),
    trigger: savedVersionTriggerSchema
  })
  .strict()

export type SavedVersion = z.infer<typeof savedVersionSchema>

export function getSavedVersions(timeline: readonly WorkItemTimelineEntry[]): SavedVersion[] {
  return timeline.flatMap((entry) => (entry.type === 'version_saved' ? [entry.payload] : []))
}

export function nextSavedVersionNumber(timeline: readonly WorkItemTimelineEntry[]): number {
  return getSavedVersions(timeline).reduce((max, version) => Math.max(max, version.number), 0) + 1
}
