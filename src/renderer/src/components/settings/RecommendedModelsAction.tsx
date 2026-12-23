import { Group, Text } from '@mantine/core'
import { MagicWandIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { missingTargets, recommendModels } from '../../../../shared/modelRecommendations'
import type { ProviderStatus } from '../../../../shared/providers'
import type { PreferenceDraft } from './usePreferenceDraft'
import { FieldAction } from '../FieldHeader'
import { ModelRecommendationModal } from './ModelRecommendationModal'

/** Fills the unsaved draft's empty step models with the recommendation; Save keeps them. */
export function RecommendedModelsAction({
  statuses,
  draft
}: {
  statuses: ProviderStatus[]
  draft: PreferenceDraft
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const recommendation = recommendModels(statuses)
  const targets = recommendation ? missingTargets(recommendation, draft.values) : {}
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Text size="sm" className="text-foreground-secondary">
        {recommendation
          ? 'Fill steps without a model from your connected providers.'
          : 'Connect Claude Code or Codex to get recommended models.'}
      </Text>
      <FieldAction
        label="Use recommended models"
        disabled={!recommendation || draft.saving}
        onClick={() => setOpened(true)}
      >
        <MagicWandIcon size={16} aria-hidden />
      </FieldAction>
      <ModelRecommendationModal
        opened={opened}
        targets={targets}
        statuses={statuses}
        onApply={() => {
          for (const [step, target] of Object.entries(targets))
            draft.change(step as keyof typeof targets, target)
          setOpened(false)
        }}
        onClose={() => setOpened(false)}
      />
    </Group>
  )
}
