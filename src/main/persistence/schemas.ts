import { z } from 'zod'
import { workItemLifecycleStates } from '../../shared/workItemLifecycle'

export const PERSISTENCE_SCHEMA_VERSION = { major: 1, minor: 0 } as const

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

const workItemLifecycleSchema = z.enum(workItemLifecycleStates)

const workItemSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  description: z.string(),
  assistanceMode: z.boolean(),
  lifecycleState: workItemLifecycleSchema,
  ordering: z.number().int().nonnegative()
})

export const appStateDocumentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema)
})

export const persistedAppStateSchema = appStateDocumentSchema.pick({
  projects: true,
  workItems: true
})

export type AppStateDocument = z.infer<typeof appStateDocumentSchema>
export type PersistedAppState = z.infer<typeof persistedAppStateSchema>
