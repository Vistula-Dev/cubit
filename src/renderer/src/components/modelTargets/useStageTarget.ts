import { useState } from 'react'
import type { ConversationModelTarget } from '../../../../shared/conversations'
import type { PreferenceKey, Preferences } from '../../../../shared/settings'
import { useSettings } from '../settings/useSettings'

export type StageTargetKey = {
  [Key in PreferenceKey]: Preferences[Key] extends ConversationModelTarget | null ? Key : never
}[PreferenceKey]

export interface StageTarget {
  target: ConversationModelTarget | null
  select: (target: ConversationModelTarget) => void
}

/** Resolves a stage's model target: this view's selection, then the preference, then the fallback. */
export function useStageTarget(
  key: StageTargetKey,
  fallback: ConversationModelTarget | null | undefined
): StageTarget {
  const { reply } = useSettings()
  const [selected, select] = useState<ConversationModelTarget | null>(null)
  return { target: selected ?? reply.settings[key] ?? fallback ?? null, select }
}
