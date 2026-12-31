import { conversationModelTargetSchema } from './modelTargets.ts'
import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { providerConfigSchema, providerDefaultsSchema, providerIds } from './providers.ts'

export const preferenceSchema = z
  .object({
    'agents.maxConcurrentRuns': z.number().int().min(1).max(16).default(4),
    'projects.defaultRepositoryLocation': z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .default('~/CubitProjects'),
    'appearance.theme': z.enum(['dark', 'light', 'system']).default('dark'),
    'appearance.fontFamily': z
      .string()
      .trim()
      .min(1)
      .max(200)
      .default("'JetBrains Mono', monospace"),
    'appearance.chatFontFamily': z.string().trim().min(1).max(200).default('Inter, sans-serif'),
    'appearance.codeFontFamily': z
      .string()
      .trim()
      .min(1)
      .max(200)
      .default("'JetBrains Mono', monospace"),
    'appearance.fontSize': z.number().int().min(10).max(24).default(16),
    'appearance.zoom': z.number().min(0.75).max(2).default(1),
    'sidebar.groupByProject': z.boolean().default(true),
    'search.fuzzy': z.boolean().default(true),
    'sidebar.split': z.number().min(15).max(85).default(50),
    'terminal.fontFamily': z.string().trim().min(1).max(200).default('monospace'),
    'terminal.fontSize': z.number().int().min(8).max(32).default(15),
    'terminal.askBeforeMultilinePaste': z.boolean().default(true),
    'terminal.cursorBlink': z.boolean().default(true),
    'terminal.scrollback': z.number().int().min(0).max(100000).default(1000),
    'workItem.richTextControls': z.boolean().default(true),
    'github.autoPublishBranches': z.boolean().default(true),
    'github.pullRequestTarget': z
      .enum(['project-default', 'work-item-source'])
      .default('project-default'),
    'planning.estimateTarget': conversationModelTargetSchema.nullable().default(null),
    'planning.planningTarget': conversationModelTargetSchema.nullable().default(null),
    'implementation.target': conversationModelTargetSchema.nullable().default(null),
    'review.target': conversationModelTargetSchema.nullable().default(null),
    'git.commitMessageTarget': conversationModelTargetSchema.nullable().default(null),
    'git.pullRequestSummaryTarget': conversationModelTargetSchema.nullable().default(null),
    'git.removeAgentCredits': z.boolean().default(true),
    'ideas.discussionTarget': conversationModelTargetSchema.nullable().default(null),
    'ideas.discoveryTarget': conversationModelTargetSchema.nullable().default(null),
    'ideas.specificationTarget': conversationModelTargetSchema.nullable().default(null),
    'ideas.breakdownTarget': conversationModelTargetSchema.nullable().default(null),
    'conversation.defaultProvider': z.enum(providerIds).default('codex'),
    /** What a message does that is sent during a Turn. */
    'conversation.whileActive': z.enum(['steer', 'queue']).default('steer'),
    /** Which key sends a message. Ctrl stands for Cmd on macOS. */
    'conversation.sendWith': z
      .enum(['enter', 'multiline-ctrl-enter', 'ctrl-enter'])
      .default('enter'),
    /** The providers and plans whose recommended models were last applied or dismissed. */
    'models.recommendationKey': z.string().max(250).nullable().default(null)
  })
  .strict()
export const settingsSchema = preferenceSchema.extend({
  providers: providerDefaultsSchema.prefault({})
})
export type Preferences = z.infer<typeof preferenceSchema>
export type PreferenceKey = keyof Preferences
export type AppSettings = z.infer<typeof settingsSchema>
export const defaultSettings = settingsSchema.parse({})
const preferencePatchShape = Object.fromEntries(
  Object.entries(preferenceSchema.shape).map(([key, schema]) => [key, schema.unwrap().optional()])
) as unknown as { [Key in PreferenceKey]: z.ZodOptional<z.ZodType<Preferences[Key]>> }
export const settingsPatchSchema = z
  .object(preferencePatchShape)
  .strict()
  .extend({
    // Built without defaults: a default here would reset every provider the patch leaves out.
    providers: z.partialRecord(z.enum(providerIds), providerConfigSchema).optional()
  })
export const settingsRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('resetAll') }).strict(),
  z.object({ action: z.literal('openFile') }).strict(),
  z.object({ action: z.literal('patch'), patch: settingsPatchSchema }).strict(),
  z
    .object({
      action: z.literal('write'),
      text: z.string().max(65536),
      expectedText: z.string().max(65536)
    })
    .strict()
])
const settingsState = {
  settings: settingsSchema,
  text: z.string(),
  path: z.string(),
  /** The names in `text` that this version does not use, such as `providers.codex.transport`. */
  unknownKeys: z.array(z.string())
}
const settingsReplies = {
  success: settingsState,
  failure: settingsState,
  actions: {}
} satisfies ReplyContract
export const settingsReplySchema = replySchemaFor(settingsReplies, { action: 'state' })
export type SettingsRequest = z.infer<typeof settingsRequestSchema>
/** The settings in effect, also when a request failed or the file holds invalid settings. */
export type SettingsReply = ActionReply<typeof settingsReplies, SettingsRequest['action']>
export interface SettingsAPI {
  colorScheme: () => Promise<'light' | 'dark'>
  onColorScheme: (listener: (scheme: 'light' | 'dark') => void) => () => void
  request: (request: SettingsRequest) => Promise<SettingsReply>
  onChanged: (listener: (reply: SettingsReply) => void) => () => void
}
