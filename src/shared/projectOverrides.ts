import { z } from 'zod'
import { preferenceSchema, type Preferences } from './settings.ts'

const summaryKey = 'git.pullRequestSummaryTarget'
const summaryOverride = z.strictObject({ value: preferenceSchema.shape[summaryKey].unwrap() })
export const projectOverridesSchema = z.strictObject({ [summaryKey]: summaryOverride.optional() })
export const overridablePreferenceKeys = projectOverridesSchema.keyof().options
export type OverridablePreferenceKey = (typeof overridablePreferenceKeys)[number]

export function effectivePreference(
  settings: Preferences,
  project: { overrides: z.infer<typeof projectOverridesSchema> },
  key: OverridablePreferenceKey
): Preferences[OverridablePreferenceKey] {
  const entry = project.overrides[key]
  return entry === undefined ? settings[key] : entry.value
}

export const setOverrideSchema = z.strictObject({
  action: z.literal('setOverride'),
  projectId: z.uuid(),
  key: z.literal(summaryKey),
  override: summaryOverride.nullable()
})
