import { ProviderStore } from '../../src/main/providers/ProviderStore.ts'
import { openSettings } from './settings.ts'

/** Opens provider storage beside the settings that hold its configuration. */
export async function openProviderStore(
  directory: string,
  storage: ConstructorParameters<typeof ProviderStore>[1]
): Promise<ProviderStore> {
  const settings = await openSettings(directory)
  return new ProviderStore(directory, storage, settings)
}
