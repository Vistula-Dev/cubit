import { Stack, Text } from '@mantine/core'
import type { ConversationMessage } from '../../../../shared/conversations'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { UserMessage } from './UserMessage'

/** A message that joined a Turn while the agent was working. */
export function SteeredMessage({
  message: { id, content, context, attachmentNames, createdAt },
  onOpenAttachment
}: {
  message: ConversationMessage
  onOpenAttachment?: (ownerId: string, index: number, name: string) => void
}): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Text className="!text-foreground-secondary" size="xs" ta="right">
        Sent while the agent worked · {formatMessageTimestamp(createdAt)}
      </Text>
      <UserMessage
        content={content}
        context={context}
        attachmentNames={attachmentNames}
        onOpenAttachment={onOpenAttachment && ((index, name) => onOpenAttachment(id, index, name))}
      />
    </Stack>
  )
}
