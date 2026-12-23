import { useState } from 'react'
import { missingTargets, recommendModels } from '../../../../shared/modelRecommendations'
import type { ProviderStatus } from '../../../../shared/providers'
import { useSettings } from '../workbench/useSettings'
import { useProviderStatuses } from '../modelTargets/useProviderStatuses'
import { ModelRecommendationModal } from './ModelRecommendationModal'

const statusPollMs = 5000

// Waits for provider checks, so a provider that is still connecting does not change the proposal.
function checksSettled(statuses: ProviderStatus[]): boolean {
  return (
    statuses.length > 0 &&
    statuses.every(
      ({ id, config, health, busy }) =>
        (id !== 'claude' && id !== 'codex') || !config.enabled || (health !== 'unchecked' && !busy)
    )
  )
}

/** Offers recommended step models once per combination of connected providers and plans. */
export function ModelRecommendationPrompt(): React.JSX.Element | null {
  const { statuses } = useProviderStatuses(true, statusPollMs)
  const { reply, loaded, request } = useSettings()
  // Closing hides the prompt at once, even while the dismissal is still being saved.
  const [closedKey, setClosedKey] = useState<string | null>(null)
  const recommendation = checksSettled(statuses) ? recommendModels(statuses) : null
  if (!loaded || !reply.ok || !recommendation) return null
  const { key } = recommendation
  const targets = missingTargets(recommendation, reply.settings)
  if (
    key === reply.settings['models.recommendationKey'] ||
    key === closedKey ||
    !Object.keys(targets).length
  )
    return null
  const close = (apply: boolean): void => {
    setClosedKey(key)
    void request({
      action: 'patch',
      patch: { ...(apply ? targets : {}), 'models.recommendationKey': key }
    })
  }
  return (
    <ModelRecommendationModal
      opened
      targets={targets}
      statuses={statuses}
      onApply={() => close(true)}
      onClose={() => close(false)}
    />
  )
}
