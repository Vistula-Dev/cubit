import { Button, Group, Stack, Text } from '@mantine/core'
import { memo, useState } from 'react'
import type { ConversationModelTarget } from '../../../../shared/modelTargets'
import type { IdeaDiscussionSuggestions } from '../../../../shared/ideas/ideas'
import { QuotedEvidence } from './IdeaSources'
import type { IdeaSuggestionProps } from './ideaViewProps'
import { SuggestionModelLabel } from './SuggestionStatus'
import { useSelectedSuggestion } from './useIdeaDiscussion'
import { buttonClass } from '../controlClasses'

export type SuggestedAnswerCandidate = IdeaDiscussionSuggestions['answers'][number]

export interface SuggestedAnswerProps extends IdeaSuggestionProps {
  answer: SuggestedAnswerCandidate
  currentTarget?: ConversationModelTarget | null
  onEdit: (answer: SuggestedAnswerCandidate) => void
  onConfirmed?: () => Promise<void> | void
}

function SuggestedAnswerActions({
  disabled,
  pending,
  onConfirm,
  onEdit,
  onDismiss
}: {
  disabled: boolean
  pending: 'confirm' | 'dismiss' | null
  onConfirm: () => void
  onEdit: () => void
  onDismiss: () => void
}): React.JSX.Element {
  const busy = pending !== null
  return (
    <Group gap="xs" wrap="wrap" onClick={(event) => event.stopPropagation()}>
      <Button
        className={buttonClass}
        size="xs"
        disabled={disabled || busy}
        loading={pending === 'confirm'}
        loaderProps={{ color: 'var(--color-background)' }}
        onClick={onConfirm}
      >
        Confirm answer
      </Button>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary disabled:!opacity-50"
        size="xs"
        disabled={disabled || busy}
        onClick={onEdit}
      >
        Edit answer
      </Button>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary disabled:!opacity-50"
        size="xs"
        disabled={disabled || busy}
        loading={pending === 'dismiss'}
        loaderProps={{ color: 'var(--color-foreground)' }}
        onClick={onDismiss}
      >
        Dismiss
      </Button>
    </Group>
  )
}

function useSuggestedAnswerAction({
  answer,
  idea,
  state,
  onConfirmed,
  onSettled
}: Pick<SuggestedAnswerProps, 'answer' | 'idea' | 'state' | 'onConfirmed'> & {
  onSettled: () => void
}): {
  pending: 'confirm' | 'dismiss' | null
  run: (kind: 'confirm' | 'dismiss') => Promise<void>
} {
  const [pending, setPending] = useState<'confirm' | 'dismiss' | null>(null)
  const run = async (kind: 'confirm' | 'dismiss'): Promise<void> => {
    setPending(kind)
    return await (async () => {
      const reply =
        kind === 'confirm'
          ? await state.request({
              action: 'confirmAnswer',
              ideaId: idea.id,
              questionId: answer.questionId,
              answer: answer.answer,
              sources: answer.sources,
              suggestionId: answer.id
            })
          : await state.request({
              action: 'dismissAnswer',
              ideaId: idea.id,
              questionId: answer.questionId,
              sources: answer.sources
            })
      if (reply) {
        onSettled()
        if (kind === 'confirm') await onConfirmed?.()
      }
    })().finally(() => {
      setPending(null)
    })
  }
  return { pending, run }
}

export const SuggestedAnswer = memo(function SuggestedAnswer({
  answer,
  currentTarget = null,
  idea,
  state,
  conversations,
  onSource,
  onEdit,
  onConfirmed
}: SuggestedAnswerProps): React.JSX.Element {
  const [selectedId, selectSuggestion] = useSelectedSuggestion()
  const selected = selectedId === answer.id
  const { pending, run } = useSuggestedAnswerAction({
    answer,
    idea,
    state,
    onConfirmed,
    onSettled: () => {
      if (selected) selectSuggestion(null)
    }
  })
  return (
    <Stack
      role="region"
      aria-label="Suggested answer"
      aria-current={selected ? 'true' : undefined}
      data-suggestion-id={answer.id}
      data-selected={selected || undefined}
      gap="xs"
      mt="xs"
      className={
        selected
          ? 'rounded border border-foreground-secondary/50 bg-foreground/5 p-2'
          : 'rounded border border-foreground-secondary/20 bg-background-secondary/40 p-2'
      }
      onClick={() => selectSuggestion(answer.id)}
    >
      <Group justify="space-between" gap="xs">
        <Text size="xs" className="!text-foreground-secondary">
          Answer found in your messages
        </Text>
        <SuggestionModelLabel provenance={answer} currentTarget={currentTarget} />
      </Group>
      <Text size="sm" className="whitespace-pre-wrap break-words">
        {answer.answer}
      </Text>
      <QuotedEvidence sources={answer.sources} conversations={conversations} onSource={onSource} />
      <SuggestedAnswerActions
        disabled={idea.archived}
        pending={pending}
        onConfirm={() => void run('confirm')}
        onEdit={() => {
          selectSuggestion(answer.id)
          onEdit(answer)
        }}
        onDismiss={() => void run('dismiss')}
      />
    </Stack>
  )
})
