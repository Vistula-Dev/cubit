import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, ChatCircleTextIcon } from '@phosphor-icons/react'

/** The Conversation that carries each stage, when it has started. */
export interface WorkItemConversationIds {
  planning: string | null
  implementation: string | null
  review: string | null
}

interface WorkItemConversationsProps {
  assistanceMode: boolean
  conversationIds: WorkItemConversationIds
  onOpenConversation: (id: string) => void
}

export function WorkItemConversations({
  assistanceMode,
  conversationIds,
  onOpenConversation
}: WorkItemConversationsProps): React.JSX.Element | null {
  const conversations = [
    { id: conversationIds.planning, label: 'Planning' },
    { id: conversationIds.implementation, label: 'Implementation' },
    { id: conversationIds.review, label: 'Review' }
  ].filter((entry): entry is { id: string; label: string } => entry.id !== null)
  if (!assistanceMode || !conversations.length) return null
  return (
    <Stack component="section" aria-label="Conversations" gap="xs">
      <Text fw={600}>Conversations</Text>
      {conversations.map(({ id, label }) => (
        <Button
          key={id}
          aria-label={`Open ${label.toLowerCase()} conversation`}
          variant="outline"
          radius="md"
          size="lg"
          fullWidth
          className="!border-dashed !border-foreground-secondary/50 !bg-background !text-foreground hover:!bg-background-secondary"
          classNames={{ label: 'flex-1 text-left' }}
          leftSection={<ChatCircleTextIcon aria-hidden size={22} />}
          rightSection={<ArrowRightIcon aria-hidden size={18} />}
          onClick={() => onOpenConversation(id)}
        >
          {label}
        </Button>
      ))}
    </Stack>
  )
}
