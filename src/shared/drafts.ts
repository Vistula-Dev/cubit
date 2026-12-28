import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

export const MAX_DRAFT_VALUE_BYTES = 2 * 1024 * 1024

const utf8Encoder = new TextEncoder()

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue | undefined }

function isJsonValue(value: unknown, seen: Set<object>): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object') return false
  if (seen.has(value)) return false
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.every((item) => isJsonValue(item, seen))
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return false
    for (const entry of Object.values(value)) {
      if (entry !== undefined && !isJsonValue(entry, seen)) return false
    }
    return true
  } finally {
    seen.delete(value)
  }
}

export function serializeDraftValue(value: unknown): string | null {
  if (!isJsonValue(value, new Set())) return null
  const serialized = JSON.stringify(value)
  if (typeof serialized !== 'string') return null
  if (utf8Encoder.encode(serialized).byteLength > MAX_DRAFT_VALUE_BYTES) return null
  return serialized
}

export const draftKindSchema = z.enum([
  'workItem',
  'project',
  'idea',
  'specification',
  'breakdown',
  'message',
  'trackerEdit',
  'form'
])
export type DraftKind = z.infer<typeof draftKindSchema>

export const draftKeySchema = z.string().trim().min(1).max(256)

export const draftValueSchema = z.custom<JsonValue>(
  (value) => serializeDraftValue(value) !== null,
  { message: 'Draft value must be valid JSON of at most 2 MB.' }
)

const idSchema = z.uuid()

export const draftSchema = z
  .object({
    key: draftKeySchema,
    kind: draftKindSchema,
    title: z.string().max(500),
    projectId: idSchema.optional(),
    workItemId: idSchema.optional(),
    ideaId: idSchema.optional(),
    conversationId: idSchema.optional(),
    attachmentIds: z.array(z.string().min(1).max(256)).max(1000).optional(),
    value: draftValueSchema,
    baseRevision: z.string().min(1).max(256).nullable(),
    updatedAt: z.iso.datetime()
  })
  .strict()
export type Draft = z.infer<typeof draftSchema>

export const draftSummarySchema = draftSchema.omit({ value: true }).strict()
export type DraftSummary = z.infer<typeof draftSummarySchema>

export type DraftOwner = Omit<DraftSummary, 'key' | 'updatedAt' | 'baseRevision'> & {
  baseRevision?: DraftSummary['baseRevision']
}

export const draftRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('read'), key: draftKeySchema }).strict(),
  z
    .object({
      action: z.literal('save'),
      draft: draftSchema,
      expectedUpdatedAt: z.iso.datetime().nullable().optional()
    })
    .strict(),
  z.object({ action: z.literal('remove'), key: draftKeySchema }).strict()
])
export type DraftRequest = z.infer<typeof draftRequestSchema>

const draftReplies = {
  success: {},
  failure: {
    conflict: z.literal(true).optional(),
    draft: draftSchema.optional()
  },
  actions: {
    list: { drafts: z.array(draftSummarySchema) },
    read: { draft: draftSchema.nullable() },
    save: { draft: draftSchema },
    remove: {}
  }
} satisfies ReplyContract

export type DraftReply<Action extends DraftRequest['action'] = DraftRequest['action']> =
  ActionReply<typeof draftReplies, Action>

export function draftReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof draftReplies, Request['action']>> {
  return replySchemaFor(draftReplies, request)
}

export const draftsChangedEventSchema = z
  .object({
    drafts: z.array(draftSummarySchema)
  })
  .strict()
export type DraftsChangedEvent = z.infer<typeof draftsChangedEventSchema>

export interface DraftsAPI {
  request: <Request extends DraftRequest>(input: Request) => Promise<DraftReply<Request['action']>>
  onChanged: (listener: (event: DraftsChangedEvent) => void) => () => void
}
