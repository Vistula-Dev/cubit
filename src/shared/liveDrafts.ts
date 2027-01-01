import { z } from 'zod'
import { draftKindSchema, draftValueSchema, type JsonValue } from './drafts.ts'

/**
 * The record a live draft belongs to. Every view of it shares the one draft. The unsent message of a
 * Conversation has the ID of that Conversation.
 */
export const liveDraftDocumentSchema = z
  .object({ kind: draftKindSchema.extract(['workItem', 'message']), id: z.uuid() })
  .strict()
export type LiveDraftDocument = z.infer<typeof liveDraftDocumentSchema>

export function liveDraftKey({ kind, id }: LiveDraftDocument): string {
  return `${kind}:${id}`
}

/** An unsaved value and the saved value its editing started from. */
export const liveDraftFieldSchema = z
  .object({ value: draftValueSchema, base: draftValueSchema })
  .strict()
export type LiveDraftField = z.infer<typeof liveDraftFieldSchema>

const fieldNameSchema = z.string().min(1).max(64)
const revisionSchema = z.number().int().nonnegative()

/** Only unsaved fields are present. The revision grows with every change to the document. */
export const liveDraftContentSchema = z
  .object({
    revision: revisionSchema,
    fields: z.record(fieldNameSchema, liveDraftFieldSchema)
  })
  .strict()

/** Text that was put back before the text of a field. */
const returnedTextSchema = z
  .object({
    text: z.string(),
    /** The revision that put it back. */
    revision: revisionSchema,
    /** The revision that last changed the field before. Edits based on it only need the text added. */
    previousRevision: revisionSchema
  })
  .strict()
export type ReturnedText = z.infer<typeof returnedTextSchema>

export const liveDraftSchema = liveDraftContentSchema
  .extend({
    document: liveDraftDocumentSchema,
    /** Whether a window took the message and is still sending it. */
    sending: z.boolean(),
    /** Only fields that did not change since their text was put back. */
    returned: z.record(fieldNameSchema, returnedTextSchema)
  })
  .strict()
export type LiveDraft = z.infer<typeof liveDraftSchema>

const documentFields = { document: liveDraftDocumentSchema }

export const liveDraftRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), ...documentFields }).strict(),
  z
    .object({
      action: z.literal('change'),
      ...documentFields,
      field: fieldNameSchema,
      /** Null when the field is back at its saved value. */
      edit: liveDraftFieldSchema.nullable(),
      /** The document revision the edit started from. */
      revision: revisionSchema
    })
    .strict(),
  /** Reports the values a save stored. Fields edited since then stay unsaved. */
  z
    .object({
      action: z.literal('saved'),
      ...documentFields,
      values: z.record(fieldNameSchema, draftValueSchema)
    })
    .strict(),
  /** Removes fields for one caller only. A field that another window took first is left out. */
  z
    .object({
      action: z.literal('take'),
      ...documentFields,
      fields: z.array(fieldNameSchema).min(1).max(1000)
    })
    .strict(),
  /** Takes a message to send it. Takes nothing while another one is being sent. */
  z
    .object({
      action: z.literal('takeToSend'),
      ...documentFields,
      fields: z.array(fieldNameSchema).min(1).max(1001)
    })
    .strict(),
  /** Puts taken text back before the text that the field has now. */
  z
    .object({
      action: z.literal('putBack'),
      ...documentFields,
      field: fieldNameSchema,
      text: z.string().min(1)
    })
    .strict(),
  /** Ends what `takeToSend` began, whether or not the message was sent. */
  z.object({ action: z.literal('endSending'), ...documentFields }).strict(),
  z.object({ action: z.literal('discard'), ...documentFields }).strict()
])
export type LiveDraftRequest = z.infer<typeof liveDraftRequestSchema>

export type LiveDraftReply = {
  /** The values of the fields that a take removed for its caller. */
  taken?: Record<string, JsonValue>
} & (
  | { ok: true; draft: LiveDraft }
  | {
      ok: false
      error: string
      /** The field changed after the revision the edit started from, so the edit was refused. */
      conflict?: true
      draft?: LiveDraft
    }
)

export interface LiveDraftsAPI {
  request: (input: LiveDraftRequest) => Promise<LiveDraftReply>
  onChanged: (listener: (draft: LiveDraft) => void) => () => void
}
