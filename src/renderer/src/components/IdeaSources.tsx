import { Button, MultiSelect, Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../shared/conversations'
import type { IdeaSource } from '../../../shared/ideas'
import { ideaInputClasses } from '../utils/ideaForms'

import { sourceKey } from '../utils/ideaForms'

export function SourceSelect({
  conversations,
  name,
  sources = [],
  label = 'Evidence'
}: {
  conversations: Conversation[]
  name: string
  sources?: IdeaSource[]
  label?: string
}): React.JSX.Element {
  return (
    <MultiSelect
      classNames={ideaInputClasses}
      label={label}
      name={name}
      searchable
      defaultValue={sources.map(sourceKey)}
      data={conversations.flatMap((conversation) =>
        conversation.turns.flatMap((turn) =>
          turn.messages.map((message) => ({
            value: sourceKey({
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
    <Stack gap={2}>
      {sources.map((source) => {
        const conversation = conversations.find((record) => record.id === source.conversationId)
        const message = conversation?.turns
          .find((turn) => turn.id === source.turnId)
          ?.messages.find((message) => message.id === source.messageId)
        return (
          <Button
            key={sourceKey(source)}
            className="!text-foreground !bg-background-secondary"
            variant="subtle"
            onClick={() => onSource(source)}
          >
            <Text truncate size="xs">
              {conversation?.title}: {message?.content.slice(0, 100) ?? 'Open evidence'}
            </Text>
          </Button>
        )
      })}
    </Stack>
  )
}
