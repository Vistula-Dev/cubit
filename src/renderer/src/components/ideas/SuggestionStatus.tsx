import { StopIcon } from '@phosphor-icons/react'
import { Button, Group, Stack, Text } from '@mantine/core'
import type { AvailableModelTarget, ConversationModelTarget } from '../../../../shared/modelTargets'
import { providerNames } from '../../../../shared/providers'
import type { Idea, SuggestionProvenance } from '../../../../shared/ideas/ideas'
import { suggestionTargetDiffers } from '../../../../shared/ideas/suggestions'
import { useModelTargets } from '../modelTargets/useModelTargets'
import { modelTargetName } from '../modelTargets/modelTargetName'
import { IconButton } from '../IconButton'
import { buttonClass } from '../controlClasses'
import type { IdeaDiscussionState } from './useIdeaDiscussion'

function formatSuggestionModel(
  provenance: Pick<SuggestionProvenance, 'providerId' | 'modelId'>,
  targets: AvailableModelTarget[]
): string {
  const match = targets.find(
    (target) => target.providerId === provenance.providerId && target.modelId === provenance.modelId
  )
  return match ? modelTargetName(match) : provenance.modelId
}

function formatExtractionTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function SuggestionModelLabel({
  provenance,
  currentTarget
}: {
  provenance: Pick<SuggestionProvenance, 'providerId' | 'modelId'>
  currentTarget: ConversationModelTarget | null
}): React.JSX.Element | null {
  const targets = useModelTargets()
  if (!suggestionTargetDiffers(provenance, currentTarget)) return null
  const model = formatSuggestionModel(provenance, targets)
  const provider = providerNames[provenance.providerId]
  const label =
    currentTarget && currentTarget.providerId !== provenance.providerId
      ? `From ${provider} · ${model}`
      : `From ${model}`
  return (
    <Text size="xs" className="!text-foreground-secondary">
      {label}
    </Text>
  )
}

function SuggestionStatusLine({
  discovery
}: {
  discovery: IdeaDiscussionState
}): React.JSX.Element | null {
  const targets = useModelTargets()
  const { suggestions, unanalyzedCount } = discovery
  if (!suggestions) return null
  const provider = providerNames[suggestions.providerId]
  const model = formatSuggestionModel(suggestions, targets)
  const unanalyzedLabel = `${unanalyzedCount} ${unanalyzedCount === 1 ? 'message' : 'messages'} not analyzed`
  const parts = [
    `Updated ${formatExtractionTime(suggestions.extractedAt)}`,
    provider,
    model,
    unanalyzedLabel,
    ...(unanalyzedCount > 0 ? ['Older than discussion'] : [])
  ]
  return (
    <Text
      size="xs"
      role="status"
      aria-label="Suggestion status"
      title={suggestions.extractedAt}
      className="!text-foreground-secondary"
    >
      {parts.join(' · ')}
    </Text>
  )
}

function SuggestionErrorNotice({
  idea,
  discovery,
  onChangeModel
}: {
  idea: Idea
  discovery: IdeaDiscussionState
  onChangeModel: () => void
}): React.JSX.Element | null {
  if (!discovery.error || discovery.errorDismissed) return null
  return (
    <Stack
      role="alert"
      gap="xs"
      className="rounded-md border border-foreground-secondary/30 bg-background-secondary/60 p-2"
    >
      <Text size="xs">{discovery.error}</Text>
      <Group gap="xs" wrap="wrap">
        <Button
          className={buttonClass}
          size="compact-xs"
          disabled={idea.archived || discovery.pending || discovery.active}
          onClick={() => void discovery.retry()}
        >
          Retry
        </Button>
        <Button
          variant="subtle"
          size="compact-xs"
          className="!text-foreground hover:!bg-foreground/10"
          disabled={idea.archived || discovery.pending}
          onClick={onChangeModel}
        >
          Change model
        </Button>
        <Button
          variant="subtle"
          size="compact-xs"
          className="!text-foreground hover:!bg-foreground/10"
          onClick={discovery.dismissError}
        >
          Continue reviewing
        </Button>
      </Group>
    </Stack>
  )
}

export function SuggestionStatus({
  idea,
  discovery,
  onChangeModel
}: {
  idea: Idea
  discovery: IdeaDiscussionState
  onChangeModel: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <SuggestionStatusLine discovery={discovery} />
      {discovery.pending && (
        <Group justify="space-between" wrap="nowrap">
          <Text size="xs" role="status" className="!text-foreground-secondary">
            Reading discussion…
          </Text>
          <IconButton
            label="Cancel extraction"
            icon={<StopIcon aria-hidden size={14} />}
            className="!text-foreground"
            onClick={() => void discovery.cancel()}
          />
        </Group>
      )}
      <SuggestionErrorNotice idea={idea} discovery={discovery} onChangeModel={onChangeModel} />
    </Stack>
  )
}
