import { SettingsStore } from '../../src/main/settings/SettingsStore.ts'

/** Loaded settings that accept every change. */
export async function openSettings(directory: string): Promise<SettingsStore> {
  const settings = new SettingsStore(directory)
  await settings.load()
  settings.connect({ beforeChange: async () => {} })
  return settings
}
