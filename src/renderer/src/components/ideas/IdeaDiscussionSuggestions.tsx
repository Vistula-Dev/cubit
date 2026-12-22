import { ArrowClockwiseIcon, LockSimpleIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import type { IdeaDiscussionSuggestions, IdeaSource } from '../../../../shared/ideas'
import type { IdeaSidebarContext } from './IdeaWorkspaceContext'
import { SourceLinks } from './IdeaSources'
import { IdeaIconButton } from './IdeaIconButton'
import { StageModelSelect } from '../modelTargets/StageModelSelect'
import { buttonClass } from '../controlClasses'

export function DiscussionRefresh({ discovery, idea }: IdeaSidebarContext): React.JSX.Element {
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

function DiscussionSuggestion({
  text,
  sources,
  caption,
  children,
  ...props
}: IdeaSidebarContext & {
  text: string
  caption?: string
  sources: IdeaSource[]
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-3">
      {caption && (
        <Text size="xs" className="!text-foreground-secondary">
          {caption}
        </Text>
      )}
      <Text size="sm">{text}</Text>
      <SourceLinks
        sources={sources}
        conversations={props.conversations}
        onSource={props.onSource}
      />
      {children}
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
  ...props
}: IdeaSidebarContext & {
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
        <IdeaIconButton
          label="Keep finding"
          icon={<PlusIcon aria-hidden size={16} />}
          disabled={props.idea.archived || pending}
          onClick={async () => {
            setPending(true)
            try {
              await props.state.request({ action: 'propose', ideaId: props.idea.id, ...finding })
            } finally {
              setPending(false)
            }
          }}
        />
      </Group>
      <SourceLinks
        sources={finding.sources}
        conversations={props.conversations}
        onSource={props.onSource}
      />
    </Stack>
  )
}

export function SuggestedFindings(props: IdeaSidebarContext): React.JSX.Element {
  const findings =
    props.discovery.suggestions?.findings.filter(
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
      <IdeaIconButton
        label="Track question"
        icon={<PlusIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onTrack}
      />
      <IdeaIconButton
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
  ...props
}: IdeaSidebarContext & {
  question: IdeaDiscussionSuggestions['questions'][number]
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const act = async (action: 'question' | 'dismissQuestion'): Promise<void> => {
    setPending(true)
    try {
      await props.state.request(
        action === 'question'
          ? { action, ideaId: props.idea.id, text: question.text, blocking: question.blocking }
          : { action, ideaId: props.idea.id, text: question.text }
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
          disabled={props.idea.archived || pending}
          onTrack={() => void act('question')}
          onDiscard={() => void act('dismissQuestion')}
        />
      </Group>
      <SourceLinks
        sources={question.sources}
        conversations={props.conversations}
        onSource={props.onSource}
      />
    </Stack>
  )
}

export function SuggestedQuestions(props: IdeaSidebarContext): React.JSX.Element | null {
  const questions =
    props.discovery.suggestions?.questions.filter(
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
  ...props
}: IdeaSidebarContext & {
  answer: IdeaDiscussionSuggestions['answers'][number]
}): React.JSX.Element {
  return (
    <DiscussionSuggestion {...props} text={answer.answer} sources={answer.sources}>
      <Text size="xs">Answer found in your messages</Text>
      <Group>
        <SuggestionAction
          disabled={props.idea.archived}
          onConfirm={() =>
            props.state.request({ action: 'confirmAnswer', ideaId: props.idea.id, ...answer })
          }
        >
          Confirm answer
        </SuggestionAction>
      </Group>
    </DiscussionSuggestion>
  )
}
