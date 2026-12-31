import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { modelCapabilitiesSchema } from './attachmentPolicy.ts'

export const providerIds = ['codex', 'claude', 'antigravity', 'opencode'] as const
export const providerIdSchema = z.enum(providerIds)
export type ProviderId = z.infer<typeof providerIdSchema>
/** The providers whose home directory can be chosen. */
export const providerHomeDescriptions = {
  codex: 'Codex home',
  claude: 'Claude Code configuration directory',
  antigravity: 'Antigravity home directory'
} satisfies Partial<Record<ProviderId, string>>
export type ProviderWithHome = keyof typeof providerHomeDescriptions
export function hasProviderHome(id: ProviderId): id is ProviderWithHome {
  return id in providerHomeDescriptions
}
export const providerNames: Record<ProviderId, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  opencode: 'OpenCode'
}
export const conversationModelTargetSchema = z
  .object({
    providerId: providerIdSchema,
    modelId: z.string().min(1).max(200),
    effort: z.string().min(1).max(100).nullable()
  })
  .strict()
export type ConversationModelTarget = z.infer<typeof conversationModelTargetSchema>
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
    model: z.string().max(200),
    effort: z.string().max(100)
  })
  .strict()
export type ProviderConfig = z.infer<typeof providerConfigSchema>
export const defaultProviderConfig = (): ProviderConfig => ({
  enabled: true,
  executable: '',
  home: '',
  model: '',
  effort: ''
})
const providerDefaults = Object.fromEntries(
  providerIds.map((id) => [id, providerConfigSchema.default(defaultProviderConfig)])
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
// Provider wire data is validated separately from the normalized allowance contract.
export const rateLimitWindowSchema = z.object({
  usedPercent: z.number().min(0),
  windowDurationMins: z.number().nonnegative().nullable().optional(),
  resetsAt: z.number().nonnegative().max(8640000000000).nullable().optional()
})
export const rateLimitSchema = z.object({
  primary: rateLimitWindowSchema.nullable().optional(),
  secondary: rateLimitWindowSchema.nullable().optional()
})
export const codexAllowanceSchema = z.object({
  rateLimits: rateLimitSchema.nullable().optional(),
  rateLimitsByLimitId: z.record(label, rateLimitSchema).nullable().optional()
})
export const allowanceWindowSchema = z
  .object({
    id: label,
    name: label.nullable(),
    usedPercent: z.number().min(0),
    windowDurationMins: z.number().nonnegative().nullable(),
    resetsAt: z.number().nonnegative().max(8640000000000).nullable(),
    readAt: z.string().datetime()
  })
  .strict()
export const allowanceGroupSchema = z
  .object({
    id: label,
    name: label.nullable(),
    kind: z.enum(['plan', 'separate', 'extraUsage']),
    windows: z.array(allowanceWindowSchema)
  })
  .strict()
export const allowanceSchema = z.object({ groups: z.array(allowanceGroupSchema) }).strict()
export type Allowance = z.infer<typeof allowanceSchema>
export const noLimitSchema = z
  .object({ reason: z.enum(['apiKey', 'noPlanLimits', 'notReported', 'notSupported']) })
  .strict()
export const allowanceErrorSchema = z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('signedOut') }).strict(),
  z.object({ reason: z.literal('notRunning') }).strict(),
  z.object({ reason: z.literal('noAnswer') }).strict(),
  z.object({ reason: z.literal('unsupportedVersion'), neededVersion: label }).strict(),
  z.object({ reason: z.literal('failed') }).strict()
])
export type AllowanceError = z.infer<typeof allowanceErrorSchema>
export type AllowanceAnswer = Allowance | z.infer<typeof noLimitSchema>
export const allowanceStatusSchema = z.union([
  noLimitSchema.extend({ at: z.string().datetime() }),
  ...allowanceErrorSchema.options.map((schema) => schema.extend({ at: z.string().datetime() }))
])
export const providerStatusSchema = z
  .object({
    id: providerIdSchema,
    config: providerConfigSchema,
    executable: path.nullable(),
    health: z.enum(['unchecked', 'healthy', 'unavailable', 'disabled']),
    running: z.boolean(),
    busy: z.boolean(),
    available: z.boolean(),
    connection: z.enum(['stopped', 'owned']),
    version: z.string().max(200).nullable(),
    authenticated: z.boolean().nullable(),
    /** The subscription plan the CLI reports, such as `pro` or `plus`. */
    plan: z.string().max(100).nullable(),
    models: z.array(providerModelSchema).max(10000),
    allowance: allowanceSchema.nullable(),
    allowanceStatus: allowanceStatusSchema.nullable(),
    allowanceReading: z.boolean(),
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
const providerState = {
  statuses: z.array(providerStatusSchema).length(providerIds.length),
  /** What a new Conversation without its own choice uses, or null if nothing is available. */
  defaultTarget: conversationModelTargetSchema.nullable()
}
const providerReplies = {
  success: providerState,
  failure: providerState,
  actions: {}
} satisfies ReplyContract
export const providerReplySchema = replySchemaFor(providerReplies, { action: 'state' })
/** The current provider statuses, also when a request failed. */
export type ProviderReply = ActionReply<typeof providerReplies, ProviderRequest['action']>
export interface ProviderAPI {
  onChanged: (listener: (reply: ProviderReply) => void) => () => void
  request: (request: ProviderRequest) => Promise<ProviderReply>
}
