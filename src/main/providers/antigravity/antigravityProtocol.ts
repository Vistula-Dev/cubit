import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'
import packageJson from '../../../../package.json' with { type: 'json' }

// `agy acp` 1.5.1 offers every model to every ACP client; older runtimes allowlist editors.
export const antigravityMinVersion = [1, 5, 1] as const

export const antigravityCapabilities = {
  images: true,
  fileReferences: true,
  imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/bmp'],
  maxContextTokens: null,
  configuredContextTokens: null
}

export const acpInitializeParams = {
  protocolVersion: 2,
  clientInfo: { name: 'cubit', title: 'Cubit', version: packageJson.version },
  clientCapabilities: {
    // Advertising writeTextFile swaps the agent's diff edits for whole-file client_edit_file.
    fs: { readTextFile: false, writeTextFile: false },
    terminal: false
  }
} as const

export const acpInitializeResponseSchema = z
  .object({
    protocolVersion: z.number().optional(),
    agentInfo: z
      .object({
        name: z.string().optional(),
        title: z.string().optional(),
        version: z.string().optional()
      })
      .optional(),
    agentCapabilities: z
      .object({
        loadSession: z.boolean().optional(),
        promptCapabilities: z
          .object({
            image: z.boolean().optional(),
            audio: z.boolean().optional(),
            embeddedContext: z.boolean().optional()
          })
          .optional(),
        sessionCapabilities: z
          .object({
            resume: z.unknown().optional(),
            list: z.unknown().optional()
          })
          .optional(),
        _meta: z.record(z.string(), z.unknown()).optional()
      })
      .optional(),
    authMethods: z
      .array(
        z.object({
          id: z.string(),
          name: z.string().optional(),
          description: z.string().optional()
        })
      )
      .optional()
  })
  .passthrough()
export type AcpInitializeResponse = z.infer<typeof acpInitializeResponseSchema>

const acpSelectOptionValueSchema = z
  .object({
    value: z.string(),
    name: z.string().optional(),
    description: z.string().optional()
  })
  .passthrough()

const acpSelectOptionGroupSchema = z
  .object({
    group: z.string().optional(),
    name: z.string().optional(),
    options: z.array(acpSelectOptionValueSchema)
  })
  .passthrough()

export const acpConfigOptionSchema = z
  .object({
    id: z.string(),
    name: z.string().optional(),
    category: z.string().optional(),
    type: z.string(),
    currentValue: z.unknown().optional(),
    options: z.array(z.union([acpSelectOptionValueSchema, acpSelectOptionGroupSchema])).optional()
  })
  .passthrough()
export type AcpConfigOption = z.infer<typeof acpConfigOptionSchema>

const acpSessionCommonFields = {
  configOptions: z.array(acpConfigOptionSchema).optional(),
  models: z
    .object({
      currentModelId: z.string().optional(),
      availableModels: z
        .array(
          z
            .object({
              modelId: z.string(),
              name: z.string().optional()
            })
            .passthrough()
        )
        .optional()
    })
    .optional()
}

export const acpSessionSetupSchema = z
  .object({
    sessionId: z.string().min(1),
    ...acpSessionCommonFields
  })
  .passthrough()
export type AcpSessionSetup = z.infer<typeof acpSessionSetupSchema>

export const acpSessionResumeSchema = z
  .object({
    sessionId: z.string().min(1).optional(),
    ...acpSessionCommonFields
  })
  .passthrough()
export type AcpSessionResume = z.infer<typeof acpSessionResumeSchema>

export const acpSetConfigOptionResponseSchema = z
  .object({
    configOptions: z.array(acpConfigOptionSchema).optional()
  })
  .passthrough()

export const acpPromptResponseSchema = z
  .object({
    stopReason: z.string().optional()
  })
  .passthrough()

export const acpContentBlockSchema = z
  .object({
    type: z.string(),
    text: z.string().optional()
  })
  .passthrough()

const acpToolLocationSchema = z
  .object({
    path: z.string().optional(),
    uri: z.string().optional(),
    line: z.number().optional()
  })
  .passthrough()

export const acpToolCallUpdateSchema = z
  .object({
    sessionUpdate: z.enum(['tool_call', 'tool_call_update']),
    toolCallId: z.string(),
    title: z.string().optional(),
    kind: z.string().optional(),
    status: z.string().optional(),
    rawInput: z.unknown().optional(),
    rawOutput: z.unknown().optional(),
    locations: z.array(acpToolLocationSchema).optional(),
    content: z.array(z.unknown()).optional(),
    _meta: z.record(z.string(), z.unknown()).optional()
  })
  .passthrough()
export type AcpToolCallUpdate = z.infer<typeof acpToolCallUpdateSchema>

export const acpSessionUpdateNotificationSchema = z
  .object({
    sessionId: z.string(),
    update: z
      .object({
        sessionUpdate: z.string(),
        content: z.unknown().optional(),
        messageId: z.string().optional(),
        configOptions: z.array(acpConfigOptionSchema).optional()
      })
      .passthrough()
  })
  .passthrough()
export type AcpSessionUpdateNotification = z.infer<typeof acpSessionUpdateNotificationSchema>

export const acpPermissionOptionSchema = z
  .object({
    optionId: z.string(),
    name: z.string().optional(),
    kind: z.string().optional()
  })
  .passthrough()

export const acpPermissionRequestSchema = z
  .object({
    sessionId: z.string(),
    toolCall: z
      .object({
        toolCallId: z.string(),
        title: z.string().optional(),
        kind: z.string().optional(),
        status: z.string().optional(),
        rawInput: z.unknown().optional(),
        locations: z.array(acpToolLocationSchema).optional()
      })
      .passthrough(),
    options: z.array(acpPermissionOptionSchema)
  })
  .passthrough()
export type AcpPermissionRequest = z.infer<typeof acpPermissionRequestSchema>

export function parseAntigravityVersion(version: string | null | undefined): string | null {
  const match = /^(?:v|agy_acp_server_)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(
    version?.trim() ?? ''
  )
  return match?.[1] ?? null
}

export function isAntigravitySupportedVersion(version: string | null | undefined): boolean {
  const normalized = parseAntigravityVersion(version)
  if (!normalized) return true
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(normalized)?.slice(1).map(Number)
  if (!parts) return true
  for (let index = 0; index < 3; index++) {
    const diff = (parts[index] ?? 0) - antigravityMinVersion[index]
    if (diff !== 0) return diff > 0
  }
  return true
}

export function antigravityAppendsSystemPrompt(initialize: AcpInitializeResponse): boolean {
  const ext = initialize.agentCapabilities?._meta?.antigravity
  if (!ext || typeof ext !== 'object') return false
  const systemPrompt = (ext as Record<string, unknown>).systemPrompt
  return (
    typeof systemPrompt === 'object' &&
    systemPrompt !== null &&
    (systemPrompt as Record<string, unknown>).append === true
  )
}

export function antigravitySessionMeta(
  initialize: AcpInitializeResponse | undefined,
  systemPromptAppend: string | undefined
): Record<string, unknown> | undefined {
  if (!initialize || !systemPromptAppend || !antigravityAppendsSystemPrompt(initialize))
    return undefined
  return { antigravity: { systemPrompt: { append: systemPromptAppend } } }
}

export function flattenConfigSelectOptions(
  option: AcpConfigOption | undefined
): Array<{ value: string; name: string }> {
  if (!option || option.type !== 'select' || !option.options) return []
  const result: Array<{ value: string; name: string }> = []
  for (const entry of option.options) {
    if ('value' in entry && typeof entry.value === 'string') {
      result.push({ value: entry.value, name: entry.name?.trim() || entry.value })
    } else if ('options' in entry && Array.isArray(entry.options)) {
      for (const child of entry.options) {
        result.push({ value: child.value, name: child.name?.trim() || child.value })
      }
    }
  }
  return result
}

export function antigravityThinkingConfig(
  configOptions: readonly AcpConfigOption[] | undefined
): AcpConfigOption | undefined {
  return configOptions?.find(
    (option) => option.category === 'thought_level' && option.type === 'select'
  )
}

export function extractAntigravityModels(setup: AcpSessionSetup): ProviderModel[] {
  const modelConfig = setup.configOptions?.find(
    (option) => option.id === 'model' || option.category === 'model'
  )
  const thinking = antigravityThinkingConfig(setup.configOptions)
  const thinkingValues = flattenConfigSelectOptions(thinking).map((option) => option.value)
  const defaultEffort =
    typeof thinking?.currentValue === 'string' && thinkingValues.includes(thinking.currentValue)
      ? thinking.currentValue
      : null

  const rawEntries =
    modelConfig?.type === 'select'
      ? flattenConfigSelectOptions(modelConfig)
      : (setup.models?.availableModels?.map((model) => ({
          value: model.modelId,
          name: model.name?.trim() || model.modelId
        })) ?? [])

  const seen = new Set<string>()
  const names = new Set<string>()
  const models: ProviderModel[] = []
  for (const entry of rawEntries) {
    const id = entry.value.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const baseName = entry.name.trim() || id
    const name = names.has(baseName) ? `${baseName} (${id})` : baseName
    names.add(baseName)
    models.push({
      id: id.slice(0, 200),
      name: name.slice(0, 200),
      efforts: thinkingValues.length ? thinkingValues : null,
      defaultEffort: thinkingValues.length ? defaultEffort : null,
      thinking: thinkingValues.length ? true : null,
      capabilities: antigravityCapabilities
    })
  }
  return models
}
