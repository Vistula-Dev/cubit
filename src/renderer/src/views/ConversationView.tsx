import { ActionIcon, Button, Group, Select, Stack, Text, Textarea, Title } from '@mantine/core'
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
  type ConversationModelTarget,
  type Conversation,
  type ConversationRequest,
  type ConversationTurn
} from '../../../shared/conversations'
import {
  providerIds,
  providerNames,
  type ProviderId,
  type ProviderRequest,
  type ProviderStatus
} from '../../../shared/providers'
import { BackButton } from '../components/BackButton'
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
  selectTarget: (target: ConversationModelTarget) => Promise<void>
  send: (prompt: string) => Promise<void>
  stop: () => Promise<void>
}

function Turn({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={700}>You</Text>
      <Text className="whitespace-pre-wrap">{turn.prompt}</Text>
      <Text fw={700}>Codex</Text>
      <Text className="whitespace-pre-wrap">
        {turn.assistantText || (turn.status === 'failed' ? 'Turn failed.' : 'Working…')}
      </Text>
      {turn.error && <Text role="alert">{turn.error}</Text>}
      <Text c="dimmed" size="sm">
        {turn.status}
      </Text>
    </Stack>
  )
}

function Composer({
  active,
  blocked,
  onSend,
  onStop
}: {
  active: boolean
  blocked: string | null
  onSend: (prompt: string) => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const send = async (): Promise<void> => {
    if (!prompt.trim() || active || blocked) return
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
        <Button leftSection={<StopIcon aria-hidden />} onClick={() => void onStop()}>
          Stop
        </Button>
      ) : (
        <Button
          disabled={!prompt.trim() || !!blocked}
          leftSection={<PaperPlaneTiltIcon aria-hidden />}
          onClick={() => void send()}
        >
          Send
        </Button>
      )}
      {blocked && <Text role="alert">{blocked}</Text>}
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
    selectTarget: (target) =>
      conversation
        ? request({ action: 'selectTarget', conversationId: conversation.id, target })
        : Promise.resolve(),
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

function useProviderStatuses(): {
  login: () => Promise<void>
  refresh: (id: ProviderId) => Promise<void>
  statuses: ProviderStatus[]
} {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const request = useCallback(async (input: ProviderRequest): Promise<void> => {
    const reply = await window.api.providers.request(input)
    setStatuses(reply.statuses)
  }, [])
  const refresh = useCallback((id: ProviderId) => request({ action: 'refresh', id }), [request])
  const login = useCallback(() => request({ action: 'login', id: 'codex' }), [request])
  useEffect(() => {
    const initial = setTimeout(() => {
      void Promise.all(providerIds.map(refresh)).then(() => request({ action: 'status' }))
    }, 0)
    const timer = setInterval(() => void request({ action: 'status' }), 1000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [refresh, request])
  return { login, refresh, statuses }
}

function RecoveryActions({
  authenticated,
  onLogin,
  onRetry,
  providerId
}: {
  authenticated: boolean | null | undefined
  onLogin: () => Promise<void>
  onRetry: (id: ProviderId) => Promise<void>
  providerId: ProviderId
}): React.JSX.Element {
  const openSettings = (): void => {
    window.dispatchEvent(new Event('open-provider-settings'))
  }
  const theme = '!bg-background-secondary !text-foreground'
  return (
    <Group>
      <Button className={theme} onClick={() => void onRetry(providerId)}>
        Retry
      </Button>
      {providerId === 'codex' && authenticated === false && (
        <Button className={theme} variant="default" onClick={() => void onLogin()}>
          Log in
        </Button>
      )}
      <Button className={theme} variant="default" onClick={openSettings}>
        Open Provider Settings
      </Button>
      <Button
        className={theme}
        variant="default"
        onClick={() => document.getElementById('conversation-model-target')?.focus()}
      >
        Choose another target
      </Button>
    </Group>
  )
}

interface ModelTargetOption {
  label: string
  model: ProviderStatus['models'][number]
  providerId: ProviderId
  value: string
}

interface ModelTargetSelectorsProps {
  active: boolean
  conversation: Conversation | null
  model?: ProviderStatus['models'][number]
  onSelect: (target: ConversationModelTarget) => Promise<void>
  selected: ConversationModelTarget | null | undefined
  targets: ModelTargetOption[]
}

function ModelTargetSelectors(props: ModelTargetSelectorsProps): React.JSX.Element {
  const { active, conversation, model, onSelect, selected, targets } = props
  const selectedValue = selected ? `${selected.providerId}:${selected.modelId}` : null
  const input = 'bg-background text-foreground border-foreground-secondary'
  return (
    <Group grow align="end">
      <Select
        classNames={{ input }}
        id="conversation-model-target"
        searchable
        disabled={active || !conversation}
        label="Model Target"
        data={targets.map(({ value, label }) => ({ value, label }))}
        placeholder={selected ? `${selected.modelId} · unavailable` : 'Select a Model Target'}
        value={targets.some(({ value }) => value === selectedValue) ? selectedValue : null}
        onChange={(value) => {
          const target = targets.find((candidate) => candidate.value === value)
          if (target)
            void onSelect({
              providerId: target.providerId,
              modelId: target.model.id,
              effort: target.model.defaultEffort
            })
        }}
      />
      {model?.efforts?.length ? (
        <Select
          classNames={{ input }}
          clearable
          disabled={active}
          label="Reasoning effort"
          data={model.efforts}
          value={selected?.effort ?? null}
          onChange={(effort) => selected && void onSelect({ ...selected, effort })}
        />
      ) : null}
    </Group>
  )
}

interface ModelTargetHeaderProps {
  active: boolean
  conversation: Conversation | null
  onSelect: (target: ConversationModelTarget) => Promise<void>
  login: () => Promise<void>
  refresh: (id: ProviderId) => Promise<void>
  statuses: ProviderStatus[]
}

function ModelTargetHeader(props: ModelTargetHeaderProps): React.JSX.Element {
  const { active, conversation, onSelect, login, refresh, statuses } = props
  const selected = conversation?.target
  const provider = statuses.find(({ id }) => id === selected?.providerId)
  const model = provider?.models.find(({ id }) => id === selected?.modelId)
  const targets = statuses.flatMap((status) =>
    status.available
      ? status.models.map((model) => ({
          value: `${status.id}:${model.id}`,
          label: `${model.name} · ${providerNames[status.id]}`,
          providerId: status.id,
          model
        }))
      : []
  )
  const unavailable = !!selected && (!provider?.available || !model)
  const allowance = provider ? allowanceUsedPercent(provider) : null

  return (
    <Stack gap="xs">
      <ModelTargetSelectors
        active={active}
        conversation={conversation}
        model={model}
        onSelect={onSelect}
        selected={selected}
        targets={targets}
      />
      <Text aria-live="polite" size="sm">
        Provider: {provider?.health ?? 'unchecked'} · Allowance:{' '}
        {allowance == null ? 'unavailable' : `${allowance}% used`}
      </Text>
      {unavailable && (
        <RecoveryActions
          authenticated={provider?.authenticated}
          onLogin={login}
          onRetry={refresh}
          providerId={selected.providerId}
        />
      )}
    </Stack>
  )
}

function allowanceUsedPercent(status: ProviderStatus): number | null {
  const limits = status.allowance?.rateLimitsByLimitId
    ? Object.values(status.allowance.rateLimitsByLimitId)
    : status.allowance?.rateLimits
      ? [status.allowance.rateLimits]
      : []
  return (
    limits.flatMap(({ primary, secondary }) => [primary, secondary]).find(Boolean)?.usedPercent ??
    null
  )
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
  const {
    active,
    conversation,
    conversations,
    create,
    error,
    remove,
    rename,
    select,
    selectTarget,
    send,
    stop
  } = useConversation(project.id)
  const { login, refresh, statuses } = useProviderStatuses()
  const selectedProvider = statuses.find(({ id }) => id === conversation?.target?.providerId)
  const selectedModel = selectedProvider?.models.some(
    ({ id }) => id === conversation?.target?.modelId
  )
  const blocked =
    conversation && (!conversation.target || !selectedProvider?.available || !selectedModel)
      ? 'Select an available Model Target before sending.'
      : null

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
        <ModelTargetHeader
          active={active}
          conversation={conversation}
          login={login}
          onSelect={selectTarget}
          refresh={refresh}
          statuses={statuses}
        />
        <Stack aria-live="polite">
          {conversation?.turns.map((turn) => (
            <Turn key={turn.id} turn={turn} />
          ))}
        </Stack>
        {error && <Text role="alert">{error}</Text>}
        <Composer active={active} blocked={blocked} onSend={send} onStop={stop} />
      </Stack>
    </main>
  )
}
