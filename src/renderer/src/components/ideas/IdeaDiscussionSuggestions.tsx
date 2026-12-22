import { ArrowClockwiseIcon, LockSimpleIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import type { IdeaDiscussionSuggestions } from '../../../../shared/ideas'
import type { IdeaSidebarContext } from './IdeaWorkspaceContext'
import { SourceLinks } from './IdeaSources'
import { IconButton } from '../IconButton'
import { StageModelSelect } from '../modelTargets/StageModelSelect'
import { buttonClass } from '../controlClasses'

type SourceProps = Pick<IdeaSidebarContext, 'conversations' | 'onSource'>
type SuggestionProps = SourceProps & Pick<IdeaSidebarContext, 'idea' | 'state'>
type SuggestionsProps = SuggestionProps & Pick<IdeaSidebarContext, 'discovery'>

export function DiscussionRefresh({
  discovery,
  idea
}: Pick<IdeaSidebarContext, 'discovery' | 'idea'>): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          From discussion
        </Text>
        <StageModelSelect stage={discovery.stage} disabled={idea.archived || discovery.pending} />
        <Tooltip label="Refresh suggestions">
          <ActionIcon
            aria-label="Refresh from discussion"
            variant="subtle"
            className="!text-foreground"
            disabled={idea.archived || discovery.pending}
            onClick={() => void discovery.refresh()}
          >
            <ArrowClockwiseIcon aria-hidden size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {discovery.pending && (
        <Text size="xs" role="status" className="!text-foreground-secondary">
          Reading discussion…
        </Text>
      )}
      {discovery.error && (
        <Text role="alert" size="sm">
          {discovery.error}
        </Text>
      )}
    </Stack>
  )
}

function SuggestionAction({
  disabled,
  onConfirm,
  children
}: {
  disabled: boolean
  onConfirm: () => Promise<unknown>
  children: React.ReactNode
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  return (
    <Button
      className={buttonClass}
      size="xs"
      disabled={disabled}
      loading={pending}
      onClick={async () => {
        setPending(true)
        try {
          await onConfirm()
        } finally {
          setPending(false)
        }
      }}
    >
      {children}
    </Button>
  )
}

function SuggestedFinding({
  finding,
  idea,
  state,
  conversations,
  onSource
}: SuggestionProps & {
  finding: IdeaDiscussionSuggestions['findings'][number]
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-3">
      <Text size="xs" className="!text-foreground-secondary">
        Suggested finding
      </Text>
      <Group justify="space-between" align="start" wrap="nowrap">
        <Text size="sm" className="min-w-0 break-words">
          {finding.text}
        </Text>
        <IconButton
          label="Keep finding"
          icon={<PlusIcon aria-hidden size={16} />}
          disabled={idea.archived || pending}
          onClick={async () => {
            setPending(true)
            try {
              await state.request({ action: 'propose', ideaId: idea.id, ...finding })
            } finally {
              setPending(false)
            }
          }}
        />
      </Group>
      <SourceLinks sources={finding.sources} conversations={conversations} onSource={onSource} />
    </Stack>
  )
}

export function SuggestedFindings({ discovery, ...props }: SuggestionsProps): React.JSX.Element {
  const findings =
    discovery.suggestions?.findings.filter(
      (candidate) => !props.idea.findings.some((finding) => finding.text === candidate.text)
    ) ?? []
  return (
    <Stack gap="sm">
      {findings.map((finding, index) => (
        <SuggestedFinding key={index} finding={finding} {...props} />
      ))}
    </Stack>
  )
}

function SuggestedQuestionTitle({
  question
}: {
  question: IdeaDiscussionSuggestions['questions'][number]
}): React.JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" className="min-w-0 flex-1">
      <Text size="sm" className="min-w-0 break-words">
        {question.text}
      </Text>
      {question.blocking && (
        <Tooltip
          label="Suggested review blocker"
          classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
        >
          <span
            role="img"
            aria-label="Suggested review blocker"
            className="inline-flex shrink-0 text-foreground-secondary"
          >
            <LockSimpleIcon aria-hidden size={14} />
          </span>
        </Tooltip>
      )}
    </Group>
  )
}

function SuggestedQuestionActions({
  disabled,
  onTrack,
  onDiscard
}: {
  disabled: boolean
  onTrack: () => void
  onDiscard: () => void
}): React.JSX.Element {
  return (
    <Group gap={2} wrap="nowrap">
      <IconButton
        label="Track question"
        icon={<PlusIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onTrack}
      />
      <IconButton
        label="Discard suggested question"
        icon={<XIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onDiscard}
      />
    </Group>
  )
}

function SuggestedQuestion({
  question,
  idea,
  state,
  conversations,
  onSource
}: SuggestionProps & {
  question: IdeaDiscussionSuggestions['questions'][number]
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const act = async (action: 'question' | 'dismissQuestion'): Promise<void> => {
    setPending(true)
    try {
      await state.request(
        action === 'question'
          ? { action, ideaId: idea.id, text: question.text, blocking: question.blocking }
          : { action, ideaId: idea.id, text: question.text }
      )
    } finally {
      setPending(false)
    }
  }
  return (
    <Stack
      role="group"
      aria-label={question.text}
      gap="xs"
      className="border-b border-foreground-secondary/20 pb-3"
    >
      <Group justify="space-between" align="start" wrap="nowrap">
        <SuggestedQuestionTitle question={question} />
        <SuggestedQuestionActions
          disabled={idea.archived || pending}
          onTrack={() => void act('question')}
          onDiscard={() => void act('dismissQuestion')}
        />
      </Group>
      <SourceLinks sources={question.sources} conversations={conversations} onSource={onSource} />
    </Stack>
  )
}

export function SuggestedQuestions({
  discovery,
  ...props
}: SuggestionsProps): React.JSX.Element | null {
  const questions =
    discovery.suggestions?.questions.filter(
      (candidate) =>
        !props.idea.questions.some((question) => question.text === candidate.text) &&
        !props.idea.dismissedQuestions?.includes(candidate.text)
    ) ?? []
  if (!questions.length) return null
  return (
    <Stack gap="sm">
      <Text size="xs" className="!text-foreground-secondary">
        Suggested questions
      </Text>
      {questions.map((question, index) => (
        <SuggestedQuestion key={index} {...props} question={question} />
      ))}
    </Stack>
  )
}

export function SuggestedAnswer({
  answer,
  idea,
  state,
  conversations,
  onSource
}: SuggestionProps & {
  answer: IdeaDiscussionSuggestions['answers'][number]
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-3">
      <Text size="sm">{answer.answer}</Text>
      <SourceLinks sources={answer.sources} conversations={conversations} onSource={onSource} />
      <Text size="xs">Answer found in your messages</Text>
      <Group>
        <SuggestionAction
          disabled={idea.archived}
          onConfirm={() => state.request({ action: 'confirmAnswer', ideaId: idea.id, ...answer })}
        >
          Confirm answer
        </SuggestionAction>
      </Group>
    </Stack>
  )
}
