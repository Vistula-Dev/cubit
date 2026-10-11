import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  attachmentIssue,
  getAttachmentPolicy,
  validateAttachments
} from '../src/shared/attachmentPolicy.ts'
import { modelsPageSchema, lmStudioModelsSchema } from '../src/main/providers/protocol.ts'

test('attachment validation intersects app limits with reported limits and model inputs', () => {
  const image = { name: 'diagram.png', mimeType: 'image/png', size: 5 }
  const textOnly = getAttachmentPolicy({
    images: false,
    maxContextTokens: 128000,
    configuredContextTokens: 4096
  })
  const vision = getAttachmentPolicy({
    images: true,
    maxContextTokens: null,
    configuredContextTokens: null
  })
  assert.match(validateAttachments([image], textOnly)!, /does not support images/)
  assert.equal(validateAttachments([image], vision), null)
  assert.equal(attachmentIssue(image, getAttachmentPolicy()), null)
  assert.equal(getAttachmentPolicy().images, null)
  assert.equal(textOnly.maxFiles, vision.maxFiles)
  assert.match(validateAttachments([{ ...image, mimeType: 'audio/wav' }], vision)!, /harness/)
  assert.equal(validateAttachments([{ ...image, mimeType: 'application/pdf' }], textOnly), null)
  assert.equal(
    validateAttachments(
      Array.from({ length: 11 }, () => image),
      vision
    ),
    'Attach at most 8 files.'
  )
  assert.equal(validateAttachments([{ ...image, size: 10 * 1024 * 1024 }], vision), null)
  assert.match(validateAttachments([{ ...image, size: 10 * 1024 * 1024 + 1 }], vision)!, /10 MiB/)
  const document = { ...image, mimeType: 'application/pdf', size: 50 * 1024 * 1024 }
  assert.equal(validateAttachments([document], vision), null)
  assert.match(validateAttachments([{ ...document, size: document.size + 1 }], vision)!, /50 MiB/)
  assert.match(validateAttachments([{ ...image, size: 0 }], vision)!, /empty/)
  assert.equal(
    getAttachmentPolicy({
      images: true,
      maxContextTokens: null,
      configuredContextTokens: null,
      attachmentLimits: { maxFiles: 100, maxFileBytes: 100 * 1024 * 1024, maxTotalBytes: null }
    }).maxFiles,
    8
  )
  const bounded = getAttachmentPolicy({
    images: true,
    maxContextTokens: null,
    configuredContextTokens: null,
    attachmentLimits: { maxFiles: 2, maxFileBytes: 8, maxTotalBytes: 9 }
  })
  assert.match(validateAttachments([image, image, image], bounded)!, /2 files/)
  assert.match(validateAttachments([{ ...image, size: 9 }], bounded)!, /File exceeds/)
  assert.match(validateAttachments([image, image], bounded)!, /in total/)
  assert.equal(validateAttachments([{ ...image, size: 8 }], bounded), null)
  const noFiles = getAttachmentPolicy({
    images: false,
    fileReferences: false,
    maxContextTokens: null,
    configuredContextTokens: null
  })
  assert.match(
    validateAttachments([{ ...image, mimeType: 'application/pdf' }], noFiles)!,
    /filesystem tools/
  )
  assert.match(validateAttachments([image], noFiles)!, /does not support images/)
  const pngOnly = { ...vision, imageMimeTypes: ['image/png'] }
  assert.match(
    validateAttachments([{ ...image, mimeType: 'image/svg+xml' }], pngOnly)!,
    /does not support image\/svg/
  )
  // Revalidating a different model never changes or drops the queued file.
  const queue = [image]
  validateAttachments(queue, textOnly)
  assert.equal(validateAttachments(queue, vision), null)
  assert.equal(queue[0], image)
})

test('IPC enforces attachment count and per-type size limits without restricting old previews', async () => {
  const { conversationAttachmentSchema, conversationRequestSchema } =
    await import('../src/shared/conversations.ts')
  const image = {
    name: 'large.png',
    mimeType: 'image/png',
    data: Buffer.alloc(11 * 1024 * 1024).toString('base64')
  }
  assert.equal(conversationAttachmentSchema.safeParse(image).success, false)
  assert.equal(
    conversationAttachmentSchema.safeParse({ ...image, mimeType: 'application/pdf' }).success,
    true
  )
  assert.equal(
    conversationRequestSchema.safeParse({
      action: 'send',
      projectId: crypto.randomUUID(),
      prompt: 'Inspect files',
      attachments: Array.from({ length: 11 }, () => ({ ...image, data: 'YQ==' }))
    }).success,
    false
  )
  assert.equal(
    conversationRequestSchema.safeParse({
      action: 'readAttachment',
      conversationId: crypto.randomUUID(),
      turnId: crypto.randomUUID(),
      index: 10
    }).success,
    true
  )
})

test('provider protocol retains advertised modalities and configured context independently', () => {
  const model = {
    model: 'text-model',
    displayName: 'Text model',
    supportedReasoningEfforts: [],
    inputModalities: ['text']
  }
  assert.deepEqual(modelsPageSchema.parse({ data: [model] }).data[0].inputModalities, ['text'])
  assert.equal(
    modelsPageSchema.parse({ data: [{ ...model, inputModalities: undefined }] }).data[0]
      .inputModalities,
    undefined
  )
  const local = lmStudioModelsSchema.parse({
    models: [
      {
        key: 'vision',
        display_name: 'Vision',
        type: 'llm',
        max_context_length: 128000,
        loaded_instances: [{ config: { context_length: 4096 } }],
        capabilities: { vision: true }
      }
    ]
  }).models[0]
  assert.equal(local.capabilities?.vision, true)
  assert.equal(local.loaded_instances?.[0].config.context_length, 4096)
  assert.equal(local.max_context_length, 128000)
})
