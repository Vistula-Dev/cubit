import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import type { IdeaDiscussionSuggestions, IdeaSource } from '../../../shared/ideas'
import type { IdeaSidebarContext } from './IdeaWorkspaceContext'
import { SourceLinks } from './IdeaSources'
import { ideaButtonClass } from '../utils/ideaForms'

export function DiscussionRefresh({ discovery, idea }: IdeaSidebarContext): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          From discussion
        </Text>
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
      className={ideaButtonClass}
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

export function SuggestedFindings(props: IdeaSidebarContext): React.JSX.Element {
  const findings =
    props.discovery.suggestions?.findings.filter(
      (candidate) => !props.idea.findings.some((finding) => finding.text === candidate.text)
    ) ?? []
  return (
    <Stack gap="sm">
      {findings.map((finding, index) => (
        <DiscussionSuggestion key={index} {...props} {...finding} caption="Suggested finding">
          <SuggestionAction
            disabled={props.idea.archived}
            onConfirm={() =>
              props.state.request({ action: 'propose', ideaId: props.idea.id, ...finding })
            }
          >
            Keep finding
          </SuggestionAction>
        </DiscussionSuggestion>
      ))}
    </Stack>
  )
}

export function SuggestedQuestions(props: IdeaSidebarContext): React.JSX.Element {
  const questions =
    props.discovery.suggestions?.questions.filter(
      (candidate) => !props.idea.questions.some((question) => question.text === candidate.text)
    ) ?? []
  return (
    <Stack gap="sm">
      {questions.map((question, index) => (
        <DiscussionSuggestion key={index} {...props} {...question} caption="Suggested question">
          <Text size="xs">
            {question.blocking ? 'Suggested review blocker' : 'Suggested open question'}
          </Text>
          <SuggestionAction
            disabled={props.idea.archived}
            onConfirm={() =>
              props.state.request({
                action: 'question',
                ideaId: props.idea.id,
                text: question.text,
                blocking: question.blocking
              })
            }
          >
            Track question
          </SuggestionAction>
        </DiscussionSuggestion>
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
