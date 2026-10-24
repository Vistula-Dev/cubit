import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, ChatCircleTextIcon } from '@phosphor-icons/react'

interface WorkItemConversationsProps {
  assistanceMode: boolean
  planningConversationId: string | null
  implementationConversationId: string | null
  reviewConversationId: string | null
  onOpenConversation: (id: string) => void
}

export function WorkItemConversations({
  assistanceMode,
  planningConversationId,
  implementationConversationId,
  reviewConversationId,
  onOpenConversation
}: WorkItemConversationsProps): React.JSX.Element | null {
  if (
    !assistanceMode ||
    (!planningConversationId && !implementationConversationId && !reviewConversationId)
  )
    return null
  const conversations = [
    { id: planningConversationId, label: 'Planning' },
    { id: implementationConversationId, label: 'Implementation' },
    { id: reviewConversationId, label: 'Review' }
  ]
  return (
    <Stack component="section" aria-label="Conversations" gap="xs">
      <Text fw={600}>Conversations</Text>
      {conversations
        .filter(({ id }) => id)
        .map(({ id, label }) => (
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
            onClick={() => onOpenConversation(id!)}
          >
            {label}
          </Button>
        ))}
    </Stack>
  )
}
