import { ProviderStore } from '../../src/main/providers/ProviderStore.ts'
import { SettingsStore } from '../../src/main/settings/SettingsStore.ts'

/** Opens provider storage beside the settings that hold its configuration. */
export async function openProviderStore(
  directory: string,
  storage: ConstructorParameters<typeof ProviderStore>[1]
): Promise<ProviderStore> {
  const settings = new SettingsStore(directory)
  await settings.load()
  return new ProviderStore(directory, storage, settings)
}
