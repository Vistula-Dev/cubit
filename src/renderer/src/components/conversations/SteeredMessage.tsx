import { Stack, Text } from '@mantine/core'
import type { ConversationMessage } from '../../../../shared/conversations'
import type { Place } from '../../../../shared/place'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import type { IdeaMessage } from '../ideas/discussions/ideaMessageContext'
import { usePlaceTarget } from '../navigation/usePlaceTarget'
import { UserMessage } from './UserMessage'

/** A message that joined a Turn while the agent was working. */
export function SteeredMessage({
  message: { id, content, context, attachmentNames, createdAt },
  place,
  ideaMessage,
  onOpenAttachment
}: {
  message: ConversationMessage
  /** Names the message for links that open it. */
  place: Extract<Place, { kind: 'message' }>
  ideaMessage?: IdeaMessage
  onOpenAttachment?: (ownerId: string, index: number, name: string) => void
}): React.JSX.Element {
  const bubble = usePlaceTarget<HTMLDivElement>(place)
  return (
    <Stack gap={4}>
      <Text className="!text-foreground-secondary" size="xs" ta="right">
        Sent while the agent worked · {formatMessageTimestamp(createdAt)}
      </Text>
      <UserMessage
        bubble={bubble}
        ideaMessage={ideaMessage}
        content={content}
        context={context}
        attachmentNames={attachmentNames}
        onOpenAttachment={onOpenAttachment && ((index, name) => onOpenAttachment(id, index, name))}
      />
    </Stack>
  )
}
