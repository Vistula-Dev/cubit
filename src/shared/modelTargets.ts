import type { AvailableModelTarget } from './conversations.ts'
import { providerNames, type ProviderStatus } from './providers.ts'

/** Every model that an available provider can run now. */
export function availableModelTargets(statuses: ProviderStatus[]): AvailableModelTarget[] {
  return statuses
    .filter(({ available }) => available)
    .flatMap(({ id, models }) =>
      models.map((model) => ({
        providerId: id,
        modelId: model.id,
        name: `${model.name} · ${providerNames[id]}`,
        efforts: model.efforts,
        defaultEffort: model.defaultEffort,
        capabilities: model.capabilities
      }))
    )
}
