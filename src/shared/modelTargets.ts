import { z } from 'zod'
import { modelCapabilitiesSchema } from './attachmentPolicy.ts'
import { conversationModelTargetSchema, providerNames, type ProviderStatus } from './providers.ts'

// Defined beside the provider reply that publishes the default Model Target.
export { conversationModelTargetSchema, type ConversationModelTarget } from './providers.ts'

export const availableModelTargetSchema = conversationModelTargetSchema
  .omit({ effort: true })
  .extend({
    name: z.string().min(1).max(200),
    efforts: z.array(z.string().min(1).max(100)).max(100).nullable(),
    defaultEffort: z.string().min(1).max(100).nullable(),
    capabilities: modelCapabilitiesSchema.optional()
  })
  .strict()
export type AvailableModelTarget = z.infer<typeof availableModelTargetSchema>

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
