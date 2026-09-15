import { z } from 'zod'
import { workItemLifecycleStates } from '../../shared/workItemLifecycle'
import { projectSchema } from '../../shared/projects'
import { conversationRecordSchema } from '../../shared/conversations'

export const PERSISTENCE_SCHEMA_VERSION = { major: 2, minor: 0 } as const

export const persistenceSchemaVersionSchema = z.object({
  major: z.number().int().positive(),
  minor: z.number().int().nonnegative()
})

export type PersistenceSchemaVersion = z.infer<typeof persistenceSchemaVersionSchema>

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
  workItems: z.array(workItemSchema),
  conversations: z.array(conversationRecordSchema).default([])
})

export const persistedAppStateSchema = appStateDocumentSchema.pick({
  projects: true,
  workItems: true,
  conversations: true
})

export const rendererAppStateSchema = appStateDocumentSchema.pick({
  projects: true,
  workItems: true
})

export type AppStateDocument = z.infer<typeof appStateDocumentSchema>
export type PersistedAppState = z.infer<typeof persistedAppStateSchema>
export type RendererAppState = z.infer<typeof rendererAppStateSchema>
