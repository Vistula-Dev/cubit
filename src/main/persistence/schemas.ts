import { z } from 'zod'
import { ideaSchema } from '../../shared/ideas.ts'
import { conversationRecordSchema } from '../../shared/conversations.ts'
import { projectSchema, workItemSchema } from '../../shared/projects.ts'

export const PERSISTENCE_SCHEMA_VERSION = { major: 4, minor: 0 } as const

export const persistenceSchemaVersionSchema = z.object({
  major: z.number().int().positive(),
  minor: z.number().int().nonnegative()
})

export type PersistenceSchemaVersion = z.infer<typeof persistenceSchemaVersionSchema>

export const appStateDocumentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  ideas: z.array(ideaSchema),
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema),
  conversations: z.array(conversationRecordSchema)
})

export const persistedAppStateSchema = z.object({
  ideas: z.array(ideaSchema),
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema),
  conversations: z.array(conversationRecordSchema)
})

export type AppStateDocument = z.infer<typeof appStateDocumentSchema>
export type PersistedAppState = z.infer<typeof persistedAppStateSchema>
