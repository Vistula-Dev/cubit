import { ActionIcon, Button, Group, Stack, Text, Textarea, Title } from '@mantine/core'
import {
  ChatCircleTextIcon,
  PencilSimpleIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  StopIcon,
  TrashIcon
} from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationRequest,
  type ConversationTurn
} from '../../../shared/conversations'
import { BackButton } from '../components/BackButton'
import { AssistantMarkdown } from '../components/AssistantMarkdown'
import { ConversationActivityTimeline } from '../components/ConversationActivityTimeline'
import type { Project } from '../models/Project'

interface ConversationViewProps {
  onBack: () => void
  project: Project
}

interface ConversationController {
  active: boolean
  conversation: Conversation | null
  conversations: Conversation[]
  error: string | null
  create: () => Promise<void>
  remove: (conversationId: string) => Promise<void>
  rename: (conversationId: string, title: string) => Promise<void>
  select: (conversationId: string) => Promise<void>
  send: (prompt: string) => Promise<void>
  stop: () => Promise<void>
}

function Turn({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={700}>You</Text>
      <Text className="whitespace-pre-wrap">{turn.prompt}</Text>
      <Text fw={700}>Codex</Text>
      {turn.assistantText ? (
        <AssistantMarkdown content={turn.assistantText} />
      ) : (
        <Text>{turn.status === 'failed' ? 'Turn failed.' : 'Working…'}</Text>
      )}
      <ConversationActivityTimeline activities={turn.activities} />
      {turn.error && <Text role="alert">{turn.error}</Text>}
      <Text c="dimmed" size="sm">
        {turn.status}
      </Text>
    </Stack>
  )
}

function Composer({
  active,
  onSend,
  onStop
}: {
  active: boolean
  onSend: (prompt: string) => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const send = async (): Promise<void> => {
    if (!prompt.trim() || active) return
    const value = prompt
    setPrompt('')
    await onSend(value)
  }

  return (
    <Stack gap="xs">
      <Textarea
        aria-label="Message Codex"
        autosize
        disabled={active}
        minRows={4}
        onChange={(event) => setPrompt(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void send()
          }
        }}
        placeholder="Ask Codex about this Project…"
        value={prompt}
      />
      {active ? (
        <Button
          aria-label="Stop active Conversation Turn"
          leftSection={<StopIcon aria-hidden />}
          onClick={() => void onStop()}
        >
          Stop
        </Button>
      ) : (
        <Button
          disabled={!prompt.trim()}
          leftSection={<PaperPlaneTiltIcon aria-hidden />}
          onClick={() => void send()}
        >
          Send
        </Button>
      )}
    </Stack>
  )
}

function useConversation(projectId: string): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [error, setError] = useState<string | null>(null)

  const request = useCallback(async (input: ConversationRequest): Promise<void> => {
    setError(null)
    try {
      const reply = await window.api.conversations.request(input)
      if (reply.ok) {
        const affectsSelection =
          input.action === 'list' ||
          input.action === 'send' ||
          input.action === 'stop' ||
          (input.action === 'read' && 'conversationId' in input)
        setConversation((current) =>
          affectsSelection || ('conversationId' in input && input.conversationId === current?.id)
            ? reply.conversation
            : current
        )
        if (reply.conversations) setConversations(reply.conversations)
        else if (reply.conversation && input.action !== 'read')
          setConversations((current) => [
            reply.conversation!,
            ...current.filter(({ id }) => id !== reply.conversation!.id)
          ])
        else if (input.action === 'delete')
          setConversations((current) => current.filter(({ id }) => id !== input.conversationId))
      } else setError(reply.error)
    } catch {
      setError('Conversation controls are unavailable. Open this application in Electron.')
    }
  }, [])

  useEffect(() => {
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.projectId === projectId) {
        setConversation((current) => (current?.id === next.id ? next : current))
        setConversations((current) => [next, ...current.filter(({ id }) => id !== next.id)])
      }
    })
    const initial = setTimeout(() => void request({ action: 'list', projectId }), 0)
    return () => {
      clearTimeout(initial)
      unsubscribe()
    }
  }, [projectId, request])

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    conversations,
    error,
    create: () => {
      setConversation(null)
      setError(null)
      return Promise.resolve()
    },
    remove: (conversationId) => request({ action: 'delete', conversationId }),
    rename: (conversationId, title) => request({ action: 'rename', conversationId, title }),
    select: (conversationId) => request({ action: 'read', conversationId }),
    send: (prompt) =>
      request(
        conversation
          ? { action: 'send', conversationId: conversation.id, prompt }
          : { action: 'send', projectId, prompt }
      ),
    stop: () =>
      conversation
        ? request({ action: 'stop', conversationId: conversation.id })
        : Promise.resolve()
  }
}

function ConversationHistoryItem({
  active,
  conversation,
  onDelete,
  onRename,
  onSelect
}: {
  active: boolean
  conversation: Conversation
  onDelete: (conversationId: string) => Promise<void>
  onRename: (conversationId: string, title: string) => Promise<void>
  onSelect: (conversationId: string) => Promise<void>
}): React.JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap">
      <Button
        leftSection={<ChatCircleTextIcon aria-hidden />}
        onClick={() => void onSelect(conversation.id)}
        size="compact-sm"
        style={{
          backgroundColor: active ? 'var(--color-background-secondary)' : 'transparent',
          color: 'var(--color-foreground)'
        }}
        variant={active ? 'filled' : 'subtle'}
      >
        {conversation.title}
      </Button>
      <Group gap={0} wrap="nowrap">
        <ActionIcon
          aria-label={`Rename ${conversation.title}`}
          onClick={() => {
            const title = window.prompt('Rename Conversation', conversation.title)
            if (title?.trim()) void onRename(conversation.id, title)
          }}
          style={{ color: 'var(--color-foreground-secondary)' }}
          variant="subtle"
        >
          <PencilSimpleIcon aria-hidden />
        </ActionIcon>
        <ActionIcon
          aria-label={`Delete ${conversation.title}`}
          disabled={conversation.status === 'starting' || conversation.status === 'active'}
          onClick={() => void onDelete(conversation.id)}
          style={{ color: 'var(--color-foreground-secondary)' }}
          variant="subtle"
        >
          <TrashIcon aria-hidden />
        </ActionIcon>
      </Group>
    </Group>
  )
}

function ConversationHistory({
  activeId,
  conversations,
  onCreate,
  onDelete,
  onRename,
  onSelect
}: {
  activeId?: string
  conversations: Conversation[]
  onCreate: () => Promise<void>
  onDelete: (conversationId: string) => Promise<void>
  onRename: (conversationId: string, title: string) => Promise<void>
  onSelect: (conversationId: string) => Promise<void>
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text fw={700}>Recent Conversations</Text>
        <Button
          leftSection={<PlusIcon aria-hidden />}
          onClick={() => void onCreate()}
          size="compact-sm"
          style={{
            backgroundColor: 'var(--color-background-secondary)',
            color: 'var(--color-foreground)'
          }}
        >
          New Conversation
        </Button>
      </Group>
      {conversations.map((item) => (
        <ConversationHistoryItem
          active={item.id === activeId}
          conversation={item}
          key={item.id}
          onDelete={onDelete}
          onRename={onRename}
          onSelect={onSelect}
        />
      ))}
    </Stack>
  )
}

export default function ConversationView({
  onBack,
  project
}: ConversationViewProps): React.JSX.Element {
  const { active, conversation, conversations, create, error, remove, rename, select, send, stop } =
    useConversation(project.id)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <BackButton onClick={onBack}>View Project Board</BackButton>
        <Title order={1} style={{ color: project.color }}>
          {project.name} Conversation
        </Title>
        <ConversationHistory
          activeId={conversation?.id}
          conversations={conversations}
          onCreate={create}
          onDelete={remove}
          onRename={rename}
          onSelect={select}
        />
        <Stack>
          {conversation?.turns.map((turn) => (
            <Turn key={turn.id} turn={turn} />
          ))}
        </Stack>
        <Text aria-atomic="true" aria-live="polite" className="sr-only" role="status">
          {active ? 'Codex is streaming a response.' : 'Codex is not streaming.'}
        </Text>
        {error && <Text role="alert">{error}</Text>}
        <Composer active={active} onSend={send} onStop={stop} />
      </Stack>
    </main>
  )
}
