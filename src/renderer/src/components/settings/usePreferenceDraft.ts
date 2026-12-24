import { useState } from 'react'
import {
  defaultSettings,
  settingsPatchSchema,
  type PreferenceKey,
  type Preferences
} from '../../../../shared/settings'
import { useSettings } from '../workbench/useSettings'

export interface PreferenceDraft {
  values: Preferences
  change: (key: PreferenceKey, value: Preferences[PreferenceKey]) => void
  dirty: boolean
  valid: boolean
  saving: boolean
  save: () => Promise<boolean>
}

export function usePreferenceDraft(): PreferenceDraft {
  const { reply, request } = useSettings()
  const [edits, setEdits] = useState<Partial<Preferences>>({})
  const [saving, setSaving] = useState(false)
  const values = { ...defaultSettings, ...reply.settings, ...edits }
  const patch = Object.fromEntries(
    Object.entries(edits).filter(([key, value]) => value !== reply.settings[key as PreferenceKey])
  ) as Partial<Preferences>
  const dirty = Object.keys(patch).length > 0
  const valid = settingsPatchSchema.safeParse(patch).success
  const change = (key: PreferenceKey, value: Preferences[PreferenceKey]): void => {
    setEdits((current) => {
      const next = { ...current, [key]: value }
      if (value === reply.settings[key]) delete next[key]
      return next
    })
  }
  const save = async (): Promise<boolean> => {
    if (saving || !valid) return false
    if (!dirty) return true
    setSaving(true)
    return await (async () => {
      const next = await request({ action: 'patch', patch })
      if (!next.ok) return false
      setEdits({})
      return true
    })().finally(() => {
      setSaving(false)
    })
  }
  return { values, change, dirty, valid, saving, save }
}
