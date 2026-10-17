import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, ChatCircleTextIcon } from '@phosphor-icons/react'

interface WorkItemConversationsProps {
  assistanceMode: boolean
  planningConversationId: string | null
  onOpenConversation: (id: string) => void
}

export function WorkItemConversations({
  assistanceMode,
  planningConversationId,
  onOpenConversation
}: WorkItemConversationsProps): React.JSX.Element | null {
  if (!assistanceMode || !planningConversationId) return null
  return (
    <Stack component="section" aria-label="Conversations" gap="xs">
      <Text fw={600}>Conversations</Text>
      <Button
        aria-label="Open planning conversation"
        variant="outline"
        radius="md"
        size="lg"
        fullWidth
        className="!border-dashed !border-kanban-planning/50 !bg-transparent !text-foreground hover:!bg-kanban-planning/10"
        classNames={{ label: 'flex-1 text-left' }}
        leftSection={<ChatCircleTextIcon aria-hidden size={22} className="text-kanban-planning" />}
        rightSection={<ArrowRightIcon aria-hidden size={18} className="text-kanban-planning" />}
        onClick={() => onOpenConversation(planningConversationId)}
      >
        Planning
      </Button>
    </Stack>
  )
}
