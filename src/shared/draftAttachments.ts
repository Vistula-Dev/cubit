import { z } from 'zod'

/** A file of an unsent message. Its content is kept in the attachment storage of the windows. */
export const draftAttachmentSchema = z
  .object({
    name: z.string().min(1).max(255),
    size: z.number().int().nonnegative(),
    mimeType: z.string().max(100),
    /** Ready means that the content is stored, so that every window can use it. */
    status: z.enum(['reading', 'ready', 'failed']),
    progress: z.number().int().min(0).max(100),
    remainingSeconds: z.number().int().nonnegative().nullable(),
    error: z.string().nullable(),
    /** Whether an open window still has the original file. */
    retryable: z.boolean(),
    /** Orders the files of a message. */
    position: z.number()
  })
  .strict()
export type DraftAttachment = z.infer<typeof draftAttachmentSchema>

const fieldPrefix = 'attachment:'

/** The live draft field of a file. Each has its own, so that windows can change them separately. */
export function attachmentField(id: string): string {
  return fieldPrefix + id
}

export function attachmentIdOf(field: string): string | undefined {
  return field.startsWith(fieldPrefix) ? field.slice(fieldPrefix.length) : undefined
}

export function isAttachmentBeingRead(value: unknown): boolean {
  return draftAttachmentSchema.safeParse(value).data?.status === 'reading'
}

/** The file once the window that read it is gone, or null if that changes nothing. */
export function interruptedAttachment(value: unknown): DraftAttachment | null {
  const { data: file } = draftAttachmentSchema.safeParse(value)
  if (!file || file.status === 'ready' || (file.status === 'failed' && !file.retryable)) return null
  return {
    ...file,
    status: 'failed',
    remainingSeconds: null,
    error: `${file.name} was not read completely. Attach it again.`,
    retryable: false
  }
}
