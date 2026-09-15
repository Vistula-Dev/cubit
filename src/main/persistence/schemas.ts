import { z } from 'zod'
import { workItemTimelineEntrySchema } from '../../shared/workItemTimeline.ts'

export const PERSISTENCE_SCHEMA_VERSION = { major: 1, minor: 2 } as const

export const persistenceSchemaVersionSchema = z.object({
  major: z.number().int().positive(),
  minor: z.number().int().nonnegative()
})

export type PersistenceSchemaVersion = z.infer<typeof persistenceSchemaVersionSchema>

const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  color: z.string(),
  repositoryLocation: z.string().min(1).nullable()
})

const workItemFields = {
  id: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  description: z.string(),
  assistanceMode: z.boolean(),
  ordering: z.number().int().nonnegative()
}

const timelineSchema = z.array(workItemTimelineEntrySchema).min(1)
const workItemSchema = z.object({ ...workItemFields, timeline: timelineSchema })
const storedWorkItemSchema = z.object({
  ...workItemFields,
  lifecycleState: z
    .enum([
      'draft',
      'planning',
      'implementing',
      'awaiting_publication_approval',
      'completed',
      'failed'
    ])
    .optional(),
  timeline: timelineSchema.optional()
})

export const appStateDocumentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  projects: z.array(projectSchema),
  workItems: z.array(storedWorkItemSchema)
})

export const persistedAppStateSchema = z.object({
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema)
})

export type AppStateDocument = z.infer<typeof appStateDocumentSchema>
export type PersistedAppState = z.infer<typeof persistedAppStateSchema>
