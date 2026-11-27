import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import type { ConversationModelTarget } from '../../../shared/conversations'
import type { RecommendedStep } from '../../../shared/modelRecommendations'
import { providerNames, type ProviderStatus } from '../../../shared/providers'
import { preferenceFields } from '../models/preferenceFields'

export type RecommendedTargets = Partial<Record<RecommendedStep, ConversationModelTarget>>

function targetLabel(target: ConversationModelTarget, statuses: ProviderStatus[]): string {
  const model = statuses
    .find(({ id }) => id === target.providerId)
    ?.models.find(({ id }) => id === target.modelId)
  return [
    model?.name ?? target.modelId,
    providerNames[target.providerId],
    target.effort && `${target.effort} effort`
  ]
    .filter(Boolean)
    .join(' · ')
}

function RecommendationRows({
  targets,
  statuses
}: {
  targets: RecommendedTargets
  statuses: ProviderStatus[]
}): React.JSX.Element {
  const entries = Object.entries(targets) as [RecommendedStep, ConversationModelTarget][]
  if (!entries.length)
    return <Text size="sm">Every step already has a model. Clear a step to fill it from here.</Text>
  return (
    <Stack gap={6} component="ul" aria-label="Recommended models" className="m-0 list-none p-0">
      {entries.map(([step, target]) => (
        <Group key={step} component="li" justify="space-between" wrap="nowrap" gap="md">
          <Text size="sm">{preferenceFields.find(({ key }) => key === step)?.label ?? step}</Text>
          <Text size="sm" className="text-right text-foreground-secondary">
            {targetLabel(target, statuses)}
          </Text>
        </Group>
      ))}
    </Stack>
  )
}

/** Previews the recommended models for steps without one and applies them on request. */
export function ModelRecommendationModal({
  opened,
  targets,
  statuses,
  onApply,
  onClose
}: {
  opened: boolean
  targets: RecommendedTargets
  statuses: ProviderStatus[]
  onApply: () => void
  onClose: () => void
}): React.JSX.Element {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Recommended models"
      size="lg"
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <Stack>
        <Text size="sm" className="text-foreground-secondary">
          Based on your connected providers and their plans. Steps that already have a model keep
          it.
        </Text>
        <RecommendationRows targets={targets} statuses={statuses} />
        <Group justify="flex-end">
          <Button className="!bg-background-secondary !text-foreground" onClick={onClose}>
            Not now
          </Button>
          <Button
            className="!bg-foreground !text-background disabled:!opacity-50"
            disabled={!Object.keys(targets).length}
            onClick={onApply}
          >
            Apply
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
