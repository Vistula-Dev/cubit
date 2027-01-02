import { ActionIcon, Group, Text } from '@mantine/core'
import { CopyIcon } from '@phosphor-icons/react'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { IdeaMessageActions } from '../ideas/discussions/IdeaMessageActions'
import type { IdeaMessage } from '../ideas/discussions/ideaMessageContext'

/** The time of a message and what can be done with it, shown on hover and focus. */
export function MessageActions({
  content,
  time,
  label,
  align = 'flex-start',
  ideaMessage
}: {
  content: string
  time?: string
  label: 'user' | 'agent'
  align?: 'flex-start' | 'flex-end'
  ideaMessage?: IdeaMessage
}): React.JSX.Element {
  return (
    <Group
      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
      justify={align}
      mt="xs"
    >
      {time && <Text size="xs">{formatMessageTimestamp(time)}</Text>}
      <IdeaMessageActions message={ideaMessage}>
        <ActionIcon
          aria-label={`Copy ${label} message as Markdown`}
          className="!text-foreground"
          onClick={() => void navigator.clipboard.writeText(content)}
          variant="subtle"
        >
          <CopyIcon />
        </ActionIcon>
      </IdeaMessageActions>
    </Group>
  )
}
