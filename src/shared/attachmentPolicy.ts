import { z } from 'zod'

export const attachmentMaxFiles = 8
export const attachmentMaxImageBytes = 10 * 1024 * 1024
export const attachmentMaxFileBytes = 50 * 1024 * 1024
const supportedImageMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

const reportedLimit = z.number().int().nonnegative().nullable()
export const attachmentLimitsSchema = z
  .object({
    maxFiles: reportedLimit,
    maxFileBytes: reportedLimit,
    maxTotalBytes: reportedLimit
  })
  .strict()

export const modelCapabilitiesSchema = z
  .object({
    images: z.boolean().nullable(),
    fileReferences: z.boolean().nullable().optional(),
    imageMimeTypes: z.array(z.string().min(1).max(100)).nullable().optional(),
    attachmentLimits: attachmentLimitsSchema.optional(),
    // shortcut: Expose reported context sizes; calculate remaining budgets when thread usage and response reserves are available.
    maxContextTokens: z.number().int().positive().nullable(),
    configuredContextTokens: z.number().int().positive().nullable()
  })
  .strict()
export type ModelCapabilities = z.infer<typeof modelCapabilitiesSchema>

export interface AttachmentFile {
  name: string
  mimeType: string
  size: number
}

export interface AttachmentPolicy {
  maxFiles: number | null
  maxImageBytes: number
  maxFileBytes: number | null
  maxTotalBytes: number | null
  images: boolean | null
  fileReferences: boolean | null
  imageMimeTypes: string[] | null
  audio: boolean
}

export function getAttachmentPolicy(capabilities?: ModelCapabilities): AttachmentPolicy {
  // All conversation providers currently use the Codex app-server input transport.
  return {
    maxFiles: Math.min(attachmentMaxFiles, capabilities?.attachmentLimits?.maxFiles ?? Infinity),
    maxImageBytes: Math.min(
      attachmentMaxImageBytes,
      capabilities?.attachmentLimits?.maxFileBytes ?? Infinity
    ),
    maxFileBytes: Math.min(
      attachmentMaxFileBytes,
      capabilities?.attachmentLimits?.maxFileBytes ?? Infinity
    ),
    maxTotalBytes: capabilities?.attachmentLimits?.maxTotalBytes ?? null,
    images: capabilities?.images ?? null,
    fileReferences: capabilities?.fileReferences ?? null,
    imageMimeTypes: supportedImageMimeTypes.filter(
      (mimeType) => !capabilities?.imageMimeTypes || capabilities.imageMimeTypes.includes(mimeType)
    ),
    audio: false
  }
}

export function attachmentIssue(file: AttachmentFile, policy: AttachmentPolicy): string | null {
  if (file.size === 0) return 'The file is empty.'
  const maxBytes = file.mimeType.startsWith('image/') ? policy.maxImageBytes : policy.maxFileBytes
  if (maxBytes !== null && file.size > maxBytes)
    return `File exceeds ${maxBytes / (1024 * 1024)} MiB.`
  if (file.mimeType.startsWith('image/') && policy.images === false)
    return 'This model does not support images. Choose an image-capable model or remove this file.'
  if (
    file.mimeType.startsWith('image/') &&
    policy.imageMimeTypes &&
    !policy.imageMimeTypes.includes(file.mimeType)
  )
    return `This provider does not support ${file.mimeType} images. Supported types: ${policy.imageMimeTypes.join(', ')}.`
  if (file.mimeType.startsWith('audio/') && !policy.audio)
    return 'Audio attachments are not supported by this harness. Remove this file or attach a transcript.'
  if (
    !file.mimeType.startsWith('image/') &&
    !file.mimeType.startsWith('audio/') &&
    policy.fileReferences === false
  )
    return 'This model does not support filesystem tools to read attached files. Choose a tool-capable model or paste text into your message.'
  return null
}

export function validateAttachments(
  files: AttachmentFile[],
  policy: AttachmentPolicy
): string | null {
  if (policy.maxFiles !== null && files.length > policy.maxFiles)
    return `Attach at most ${policy.maxFiles} files.`
  if (
    policy.maxTotalBytes !== null &&
    files.reduce((size, file) => size + file.size, 0) > policy.maxTotalBytes
  )
    return `Attachments exceed ${policy.maxTotalBytes / (1024 * 1024)} MiB in total.`
  for (const file of files) {
    const issue = attachmentIssue(file, policy)
    if (issue) return `${file.name}: ${issue}`
  }
  return null
}
