import { ActionIcon, Group, MultiSelect, Stack, Tooltip } from '@mantine/core'
import { ChatCircleTextIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../shared/conversations'
import type { IdeaSource } from '../../../../shared/ideas/ideas'
import { ideaSourceKey } from '../../../../shared/ideas/ideaEvidence'
import { quotedMessagesForSources } from './answerEditorModel'
import { parseSources } from './ideaForms'
import { inputClasses } from '../controlClasses'

/** Picks source messages: controlled with `sources`, or a form field with `name`. */
export function SourceSelect({
  conversations,
  name,
  sources,
  label = 'Evidence',
  onChange
}: {
  conversations: Conversation[]
  name?: string
  sources?: IdeaSource[]
  label?: string
  onChange?: (sources: IdeaSource[]) => void
}): React.JSX.Element {
  return (
    <MultiSelect
      classNames={inputClasses}
      label={label}
      name={name}
      searchable
      onChange={(keys) => onChange?.(parseSources(keys))}
      value={sources?.map(ideaSourceKey)}
      data={conversations.flatMap((conversation) =>
        conversation.turns
          .filter((turn) => turn.status === 'completed')
          .flatMap((turn) =>
            turn.messages.map((message) => ({
              value: ideaSourceKey({
                conversationId: conversation.id,
                turnId: turn.id,
                messageId: message.id
              }),
              label: `${conversation.title} · ${message.role}: ${message.content.slice(0, 100)}`
            }))
          )
      )}
    />
  )
}

export function SourceLinks({
  sources,
  conversations,
  onSource
}: {
  sources: IdeaSource[]
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  return (
    <Group gap="xs">
      {sources.map((source) => {
        const conversation = conversations.find((record) => record.id === source.conversationId)
        const message = conversation?.turns
          .find((turn) => turn.id === source.turnId)
          ?.messages.find((message) => message.id === source.messageId)
        const label = `${conversation?.title ?? 'Conversation'}: ${message?.content.slice(0, 100) ?? 'Open evidence'}`
        return (
          <Tooltip
            key={ideaSourceKey(source)}
            label={label}
            multiline
            w={280}
            withArrow
            classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
          >
            <ActionIcon
              aria-label={label}
              className="!bg-foreground-secondary/30 !text-foreground hover:!bg-foreground-secondary/50"
              radius="xl"
              variant="filled"
              onClick={() => onSource(source)}
            >
              <ChatCircleTextIcon aria-hidden size={16} />
            </ActionIcon>
          </Tooltip>
        )
      })}
    </Group>
  )
}

export function SourceQuote({
  className,
  children
}: {
  className: string
  children: string
}): React.JSX.Element {
  return (
    <blockquote
      className={`m-0 border-l-2 border-foreground-secondary/40 pl-2 whitespace-pre-wrap break-words ${className}`}
    >
      {children}
    </blockquote>
  )
}

export function QuotedEvidence({
  sources,
  conversations,
  onSource
}: {
  sources: IdeaSource[]
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  const quotes = quotedMessagesForSources(sources, conversations)
  return (
    <Stack gap={4}>
      {quotes.map((quote) => (
        <SourceQuote
          key={ideaSourceKey(quote.source)}
          className="text-xs text-foreground-secondary"
        >
          {quote.content}
        </SourceQuote>
      ))}
      <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
    </Stack>
  )
}
