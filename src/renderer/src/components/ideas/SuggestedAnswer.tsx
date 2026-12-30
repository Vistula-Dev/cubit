import { Button, Group, Stack, Text } from '@mantine/core'
import { memo, useState } from 'react'
import type { IdeaDiscussionSuggestions } from '../../../../shared/ideas/ideas'
import { QuotedEvidence } from './IdeaSources'
import type { IdeaSuggestionProps } from './ideaViewProps'
import { buttonClass } from '../controlClasses'

export type SuggestedAnswerCandidate = IdeaDiscussionSuggestions['answers'][number]

export interface SuggestedAnswerProps extends IdeaSuggestionProps {
  answer: SuggestedAnswerCandidate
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
    <Group gap="xs" wrap="wrap">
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
  onConfirmed
}: Pick<SuggestedAnswerProps, 'answer' | 'idea' | 'state' | 'onConfirmed'>): {
  pending: 'confirm' | 'dismiss' | null
  run: (kind: 'confirm' | 'dismiss') => Promise<void>
} {
  const [pending, setPending] = useState<'confirm' | 'dismiss' | null>(null)
  const run = async (kind: 'confirm' | 'dismiss'): Promise<void> => {
    setPending(kind)
    return await (async () => {
      const reply =
        kind === 'confirm'
          ? await state.request({ action: 'confirmAnswer', ideaId: idea.id, ...answer })
          : await state.request({
              action: 'dismissAnswer',
              ideaId: idea.id,
              questionId: answer.questionId,
              sources: answer.sources
            })
      if (reply && kind === 'confirm') await onConfirmed?.()
    })().finally(() => {
      setPending(null)
    })
  }
  return { pending, run }
}

export const SuggestedAnswer = memo(function SuggestedAnswer({
  answer,
  idea,
  state,
  conversations,
  onSource,
  onEdit,
  onConfirmed
}: SuggestedAnswerProps): React.JSX.Element {
  const { pending, run } = useSuggestedAnswerAction({ answer, idea, state, onConfirmed })
  return (
    <Stack
      role="region"
      aria-label="Suggested answer"
      gap="xs"
      mt="xs"
      className="rounded border border-foreground-secondary/20 bg-background-secondary/40 p-2"
    >
      <Text size="xs" className="!text-foreground-secondary">
        Answer found in your messages
      </Text>
      <Text size="sm" className="whitespace-pre-wrap break-words">
        {answer.answer}
      </Text>
      <QuotedEvidence sources={answer.sources} conversations={conversations} onSource={onSource} />
      <SuggestedAnswerActions
        disabled={idea.archived}
        pending={pending}
        onConfirm={() => void run('confirm')}
        onEdit={() => onEdit(answer)}
        onDismiss={() => void run('dismiss')}
      />
    </Stack>
  )
})
