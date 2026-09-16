import { ActionIcon, Button, Group, Select, Stack, Text, Textarea, Title } from '@mantine/core'
import {
  ChatCircleTextIcon,
  PencilSimpleIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  StopIcon,
  TrashIcon
} from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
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
  conversationId: string | null
  onBack: () => void
  onConversationChange: (selection: ConversationSelection) => void
  onProjectChange: (projectId: string | null) => void
  project?: Project
  projects: Project[]
  source: 'chat' | 'project'
}

export interface ConversationSelection {
  conversationId: string | null
  projectId: string | null
}

interface ConversationController {
  active: boolean
  conversation: Conversation | null
  conversations: Conversation[]
  error: string | null
  projectLocked: boolean
  create: () => Promise<void>
  remove: (conversationId: string) => Promise<void>
  rename: (conversationId: string, title: string) => Promise<void>
  select: (conversationId: string) => Promise<void>
  send: (prompt: string) => Promise<void>
  stop: () => Promise<void>
}

function upsertConversation(current: Conversation[], next: Conversation): Conversation[] {
  return [next, ...current.filter(({ id }) => id !== next.id)]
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
  disabled,
  onSend,
  onStop
}: {
  active: boolean
  disabled: boolean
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
        disabled={active || disabled}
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
          disabled={disabled || !prompt.trim()}
          leftSection={<PaperPlaneTiltIcon aria-hidden />}
          onClick={() => void send()}
        >
          Send
        </Button>
      )}
    </Stack>
  )
}

function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: ConversationViewProps['onConversationChange']
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)

  const request = useCallback(
    async (input: ConversationRequest): Promise<void> => {
      setError(null)
      try {
        const reply = await window.api.conversations.request(input)
        if (reply.ok) {
          const affectsSelection =
            input.action === 'send' ||
            input.action === 'stop' ||
            (input.action === 'read' && 'conversationId' in input)
          setConversation((current) =>
            affectsSelection || ('conversationId' in input && input.conversationId === current?.id)
              ? reply.conversation
              : current
          )
          if (affectsSelection && reply.conversation)
            onConversationChange({
              conversationId: reply.conversation.id,
              projectId: reply.conversation.projectId
            })
          if (reply.conversations) setConversations(reply.conversations)
          else if (reply.conversation && input.action !== 'read')
            setConversations((current) => upsertConversation(current, reply.conversation!))
          else if (input.action === 'delete')
            setConversations((current) => current.filter(({ id }) => id !== input.conversationId))
          if (input.action === 'delete' && input.conversationId === conversationId)
            onConversationChange({ conversationId: null, projectId: projectId ?? null })
        } else setError(reply.error)
      } catch {
        setError('Conversation controls are unavailable. Open this application in Electron.')
      }
    },
    [conversationId, onConversationChange, projectId]
  )

  useEffect(() => {
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.projectId === projectId) {
        if (next.id === conversationId || (conversationId === null && creatingRef.current))
          setConversation(next)
        if (conversationId === null && creatingRef.current)
          onConversationChange({ conversationId: next.id, projectId: next.projectId })
        setConversations((current) => upsertConversation(current, next))
      }
    })
    const initial = setTimeout(() => {
      if (conversationId && projectId)
        void Promise.all([
          request({ action: 'list', projectId }),
          request({ action: 'read', conversationId })
        ])
      else if (projectId) void request({ action: 'list', projectId })
      else {
        setConversation(null)
        setConversations([])
      }
    }, 0)
    return () => {
      clearTimeout(initial)
      unsubscribe()
    }
  }, [conversationId, onConversationChange, projectId, request])

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    conversations,
    error,
    projectLocked: creating || Boolean(conversationId || conversation),
    create: () => {
      setConversation(null)
      setError(null)
      onConversationChange({ conversationId: null, projectId: projectId ?? null })
      return Promise.resolve()
    },
    remove: (conversationId) => request({ action: 'delete', conversationId }),
    rename: (conversationId, title) => request({ action: 'rename', conversationId, title }),
    select: (conversationId) => request({ action: 'read', conversationId }),
    send: async (prompt) => {
      if (!projectId) return
      const selectedId = conversationId ?? conversation?.id
      if (!selectedId) {
        creatingRef.current = true
        setCreating(true)
      }
      try {
        await request(
          selectedId
            ? { action: 'send', conversationId: selectedId, prompt }
            : { action: 'send', projectId, prompt }
        )
      } finally {
        creatingRef.current = false
        setCreating(false)
      }
    },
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

function ConversationHeader({
  locked,
  onBack,
  onProjectChange,
  project,
  projects,
  source
}: Pick<ConversationViewProps, 'onBack' | 'onProjectChange' | 'project' | 'projects' | 'source'> & {
  locked: boolean
}): React.JSX.Element {
  return (
    <>
      <BackButton onClick={onBack}>
        {source === 'project' ? 'View Project Board' : 'Return to My Projects'}
      </BackButton>
      <Title order={1} style={project ? { color: project.color } : undefined}>
        {project ? `${project.name} Conversation` : 'Conversations'}
      </Title>
      {source === 'chat' && (
        <Select
          aria-label="Project"
          data={projects.map(({ id, name }) => ({ label: name, value: id }))}
          disabled={locked}
          label="Project"
          onChange={onProjectChange}
          placeholder="Choose a Project"
          value={project?.id ?? null}
        />
      )}
    </>
  )
}

export default function ConversationView(props: ConversationViewProps): React.JSX.Element {
  const { conversationId, onConversationChange, project } = props
  const {
    active,
    conversation,
    conversations,
    create,
    error,
    projectLocked,
    remove,
    rename,
    select,
    send,
    stop
  } = useConversation(project?.id, conversationId, onConversationChange)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <ConversationHeader {...props} locked={projectLocked} />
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
        <Composer active={active} disabled={!project} onSend={send} onStop={stop} />
      </Stack>
    </main>
  )
}
