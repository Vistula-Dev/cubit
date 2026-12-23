import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { modelCapabilitiesSchema } from './attachmentPolicy.ts'

export const hostedProviderIds = ['codex', 'claude', 'antigravity', 'opencode'] as const
export type HostedProviderId = (typeof hostedProviderIds)[number]
/** The hosted providers whose home directory can be chosen. */
export const hostedHomeDescriptions = {
  codex: 'Codex home',
  claude: 'Claude Code configuration directory',
  antigravity: 'Antigravity home directory'
} satisfies Partial<Record<HostedProviderId, string>>
export type ProviderWithHome = keyof typeof hostedHomeDescriptions
export const localProviderIds = ['ollama', 'lmstudio'] as const
export type LocalProviderId = (typeof localProviderIds)[number]
export const providerIds = [...hostedProviderIds, ...localProviderIds] as const
export const providerIdSchema = z.enum(providerIds)
export type ProviderId = z.infer<typeof providerIdSchema>
export function isHostedProvider(id: ProviderId): id is HostedProviderId {
  return (hostedProviderIds as readonly string[]).includes(id)
}
export function hasProviderHome(id: ProviderId): id is ProviderWithHome {
  return id in hostedHomeDescriptions
}
/** Local models run through Codex, so only the other hosted providers have a runtime of their own. */
export function runsOnCodex(id: ProviderId): boolean {
  return id === 'codex' || !isHostedProvider(id)
}
export const providerNames: Record<ProviderId, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  ollama: 'Ollama',
  lmstudio: 'LM Studio'
}
const label = z.string().min(1).max(200)
const path = z
  .string()
  .max(4096)
  .refine((value) => [...value].every((character) => character.charCodeAt(0) >= 32))
export const providerConfigSchema = z
  .object({
    enabled: z.boolean(),
    executable: path,
    home: path,
    port: z.number().int().min(1024).max(65535),
    model: z.string().max(200),
    effort: z.string().max(100)
  })
  .strict()
export type ProviderConfig = z.infer<typeof providerConfigSchema>
export const defaultProviderConfig = (id: ProviderId): ProviderConfig => ({
  enabled: true,
  executable: '',
  home: '',
  port: id === 'lmstudio' ? 1234 : 11434,
  model: '',
  effort: ''
})
const providerDefaults = Object.fromEntries(
  providerIds.map((id) => [id, providerConfigSchema.default(() => defaultProviderConfig(id))])
) as Record<ProviderId, z.ZodDefault<typeof providerConfigSchema>>
export const providerDefaultsSchema = z.strictObject(providerDefaults)
export const providerModelSchema = z
  .object({
    id: label,
    name: label,
    efforts: z.array(label).max(100).nullable(),
    defaultEffort: label.nullable(),
    thinking: z.boolean().nullable(),
    capabilities: modelCapabilitiesSchema.optional()
  })
  .strict()
export type ProviderModel = z.infer<typeof providerModelSchema>
export const allowanceWindowSchema = z.object({
  usedPercent: z.number().min(0),
  windowDurationMins: z.number().nonnegative().nullable().optional(),
  resetsAt: z.number().nonnegative().max(8640000000000).nullable().optional()
})
export const rateLimitSchema = z.object({
  primary: allowanceWindowSchema.nullable().optional(),
  secondary: allowanceWindowSchema.nullable().optional()
})
export const allowanceSchema = z.object({
  rateLimits: rateLimitSchema.nullable().optional(),
  rateLimitsByLimitId: z.record(label, rateLimitSchema).nullable().optional()
})
export type Allowance = z.infer<typeof allowanceSchema>
export const providerStatusSchema = z
  .object({
    id: providerIdSchema,
    config: providerConfigSchema,
    executable: path.nullable(),
    health: z.enum(['unchecked', 'healthy', 'unavailable', 'disabled']),
    running: z.boolean(),
    busy: z.boolean(),
    available: z.boolean(),
    connection: z.enum(['stopped', 'owned', 'external']),
    version: z.string().max(200).nullable(),
    authenticated: z.boolean().nullable(),
    /** The subscription plan the CLI reports, such as `pro` or `plus`. */
    plan: z.string().max(100).nullable(),
    models: z.array(providerModelSchema).max(10000),
    allowance: allowanceSchema.nullable(),
    allowanceFailure: z.string().max(300).nullable(),
    allowanceCheckedAt: z.string().nullable(),
    lastFailure: z
      .object({ message: z.string().max(300), at: z.string() })
      .strict()
      .nullable(),
    checkedAt: z.string().nullable(),
    /** A newer CLI release and the command that installs it the same way the current one was. */
    update: z
      .object({ latest: z.string().max(200), command: z.string().max(4400) })
      .strict()
      .nullable(),
    hasCredential: z.boolean(),
    secureStorage: z.boolean()
  })
  .strict()
export type ProviderStatus = z.infer<typeof providerStatusSchema>
export const providerRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('usage') }).strict(),
  z
    .object({
      action: z.enum([
        'discover',
        'login',
        'start',
        'refresh',
        'stop',
        'selectExecutable',
        'selectHome',
        'importCredential',
        'clearCredential',
        'update'
      ]),
      id: providerIdSchema
    })
    .strict(),
  z
    .object({ action: z.literal('configure'), id: providerIdSchema, config: providerConfigSchema })
    .strict()
])
export type ProviderRequest = z.infer<typeof providerRequestSchema>
const providerState = { statuses: z.array(providerStatusSchema).length(providerIds.length) }
const providerReplies = {
  success: providerState,
  failure: providerState,
  actions: {}
} satisfies ReplyContract
export const providerReplySchema = replySchemaFor(providerReplies, { action: 'state' })
/** The current provider statuses, also when a request failed. */
export type ProviderReply = ActionReply<typeof providerReplies, ProviderRequest['action']>
export interface ProviderAPI {
  request: (request: ProviderRequest) => Promise<ProviderReply>
}
