import { z } from 'zod'
import { conversationRecordSchema } from '../../shared/conversations.ts'
import { projectSchema, workItemSchema } from '../../shared/projects.ts'

export const PERSISTENCE_SCHEMA_VERSION = { major: 2, minor: 1 } as const

export const persistenceSchemaVersionSchema = z.object({
  major: z.number().int().positive(),
  minor: z.number().int().nonnegative()
})

export type PersistenceSchemaVersion = z.infer<typeof persistenceSchemaVersionSchema>

export const legacyWorkItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'awaiting_publication_approval',
  'review',
  'completed',
  'failed',
  'execution_proposal',
  'execution_proposal_failed'
] as const

const legacyWorkItemSchema = workItemSchema.omit({ timeline: true }).extend({
  lifecycleState: z.enum(legacyWorkItemLifecycleStates)
})

export const appStateDocumentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  projects: z.array(projectSchema),
  workItems: z.array(z.union([workItemSchema, legacyWorkItemSchema])),
  conversations: z.array(conversationRecordSchema).default([])
})

export const persistedAppStateSchema = z.object({
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema),
  conversations: z.array(conversationRecordSchema)
})

export type AppStateDocument = z.infer<typeof appStateDocumentSchema>
export type PersistedAppState = z.infer<typeof persistedAppStateSchema>
