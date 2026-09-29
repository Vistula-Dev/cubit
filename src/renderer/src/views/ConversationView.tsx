import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  Textarea,
  Title
} from '@mantine/core'
import {
  ChatCircleTextIcon,
  PencilSimpleIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  StopIcon,
  TrashIcon
} from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  isConversationTurnActive,
  type ConversationModelTarget,
  type Conversation,
  type ConversationRequest,
  type ConversationSkill,
  type ConversationTurn,
  type PermissionDecision
} from '../../../shared/conversations'
import {
  providerIds,
  providerNames,
  type ProviderId,
  type ProviderRequest,
  type ProviderStatus
} from '../../../shared/providers'
import { BackButton } from '../components/BackButton'
import { AssistantMarkdown } from '../components/AssistantMarkdown'
import { ConversationActivityTimeline } from '../components/ConversationActivityTimeline'
import GitDiff from '../components/GitDiff'
import { ModelTargetSelect } from '../components/ModelTargetSelect'
import type { Project } from '../models/Project'
import type { WorkItemData } from '../../../shared/projects'
import {
  implementationRunDisplayName,
  type ExecutionProfile
} from '../../../shared/implementationRuns'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle'
import { getCurrentExecutionProposal } from '../../../shared/workItemTimeline'
import type { ExecutionProposal } from '../../../shared/executionProposal'

interface ConversationViewProps {
  onConversationDeleted?: (conversationId: string) => void
  conversationId: string | null
  onBack: () => void
  onConversationChange: (selection: ConversationSelection) => void
  onProjectChange: (projectId: string | null) => void
  onWorkItemsChange: () => Promise<void>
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
  planningAccepted: boolean
  target: ConversationModelTarget | null
  create: () => Promise<void>
  remove: (conversationId: string) => Promise<void>
  promote: (turnId: string) => Promise<void>
  acceptPlanning: () => Promise<void>
  startImplementation: (profile: ExecutionProfile) => Promise<void>
  pauseImplementation: () => Promise<void>
  resumeImplementation: () => Promise<void>
  cancelImplementation: () => Promise<void>
  finishImplementation: () => Promise<void>
  rerunChecks: () => Promise<void>
  respondToPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  rename: (conversationId: string, title: string) => Promise<void>
  select: (conversationId: string) => Promise<void>
  selectTarget: (target: ConversationModelTarget) => Promise<void>
  send: (prompt: string) => Promise<void>
  stop: () => Promise<void>
}

function upsertConversation(current: Conversation[], next: Conversation): Conversation[] {
  return [next, ...current.filter(({ id }) => id !== next.id)]
}

function TurnPrompt({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  if (turn.promptOrigin === 'user')
    return <Text className="whitespace-pre-wrap">{turn.prompt}</Text>
  return (
    <details className="rounded-md border border-foreground-secondary bg-background-secondary p-2">
      <summary className="cursor-pointer text-sm text-foreground-secondary">
        Show injected prompt
      </summary>
      <Text className="mt-2 whitespace-pre-wrap" size="sm">
        {turn.prompt}
      </Text>
    </details>
  )
}

function Turn({
  canPromote,
  onPromote,
  onPermission,
  turn
}: {
  canPromote: boolean
  onPromote: (turnId: string) => Promise<void>
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  turn: ConversationTurn
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={700}>{turn.promptOrigin === 'user' ? 'You' : 'Application'}</Text>
      <TurnPrompt turn={turn} />
      <Text fw={700}>Codex</Text>
      {turn.runId && (
        <Text size="sm">Implementation Run {implementationRunDisplayName(turn.runId)}</Text>
      )}
      {turn.assistantText ? (
        <AssistantMarkdown content={turn.assistantText} />
      ) : (
        <Text>{turn.status === 'failed' ? 'Turn failed.' : 'Working…'}</Text>
      )}
      <ConversationActivityTimeline activities={turn.activities} onPermission={onPermission} />
      {turn.assistantText && (
        <Button
          disabled={!canPromote}
          leftSection={<PlusIcon aria-hidden />}
          onClick={() => void onPromote(turn.id)}
          variant="default"
        >
          Create Work Item from this design
        </Button>
      )}
      {turn.error && <Text role="alert">{turn.error}</Text>}
      <Text c="dimmed" size="sm">
        {turn.status}
      </Text>
    </Stack>
  )
}

function SkillPicker({
  activeIndex,
  onSelect,
  skills
}: {
  activeIndex: number
  onSelect: (skill: ConversationSkill) => void
  skills: ConversationSkill[]
}): React.JSX.Element {
  return (
    <Stack gap={0} role="listbox" aria-label="Codex skills">
      {skills.map((skill, index) => (
        <Button
          aria-selected={index === activeIndex}
          key={skill.name}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(skill)}
          role="option"
          style={{
            backgroundColor:
              index === activeIndex ? 'var(--color-background-secondary)' : 'transparent',
            color: 'var(--color-foreground)'
          }}
          variant={index === activeIndex ? 'filled' : 'subtle'}
        >
          ${skill.name} — {skill.description}
        </Button>
      ))}
    </Stack>
  )
}

function useSkillCompletion(
  prompt: string,
  setPrompt: (value: string) => void,
  skills: ConversationSkill[]
): {
  activeIndex: number
  chooseSkill: (skill: ConversationSkill) => void
  matchingSkills: ConversationSkill[]
  onChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean
} {
  const [activeIndex, setActiveIndex] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const match = prompt.match(/(?:^|\s)\$([\w:-]*)$/)
  const matchingSkills =
    match && !dismissed
      ? skills.filter(({ name }) => name.toLowerCase().startsWith(match[1].toLowerCase()))
      : []
  const chooseSkill = (skill: ConversationSkill): void => {
    setPrompt(
      `${prompt.slice(0, match?.index)}${match?.[0].startsWith(' ') ? ' ' : ''}$${skill.name} `
    )
    setActiveIndex(0)
    setDismissed(false)
  }
  const onChange = (value: string): void => {
    setPrompt(value)
    setActiveIndex(0)
    setDismissed(false)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!matchingSkills.length) return false
    if (event.key === 'ArrowDown') setActiveIndex((activeIndex + 1) % matchingSkills.length)
    else if (event.key === 'ArrowUp')
      setActiveIndex((activeIndex - 1 + matchingSkills.length) % matchingSkills.length)
    else if (event.key === 'Escape') setDismissed(true)
    else if (event.key === 'Enter') chooseSkill(matchingSkills[activeIndex])
    else return false
    event.preventDefault()
    return true
  }
  return { activeIndex, chooseSkill, matchingSkills, onChange, onKeyDown }
}

function Composer({
  active,
  blocked,
  disabled,
  onSend,
  onStop,
  runActive,
  stopLabel,
  skills
}: {
  active: boolean
  blocked: string | null
  disabled: boolean
  onSend: (prompt: string) => Promise<void>
  onStop: () => Promise<void>
  runActive: boolean
  stopLabel: string
  skills: ConversationSkill[]
}): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const completion = useSkillCompletion(prompt, setPrompt, skills)
  const send = async (): Promise<void> => {
    if (!prompt.trim() || active || blocked || disabled) return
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
        onChange={(event) => completion.onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (!completion.onKeyDown(event) && event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void send()
          }
        }}
        placeholder={
          runActive ? 'Continue this Implementation Run…' : 'Ask Codex about this Project…'
        }
        value={prompt}
      />
      {completion.matchingSkills.length > 0 && (
        <SkillPicker
          activeIndex={completion.activeIndex}
          onSelect={completion.chooseSkill}
          skills={completion.matchingSkills}
        />
      )}
      {active ? (
        <Button
          aria-label={stopLabel}
          leftSection={<StopIcon aria-hidden />}
          onClick={() => void onStop()}
        >
          {stopLabel}
        </Button>
      ) : (
        <Button
          disabled={disabled || !prompt.trim() || !!blocked}
          leftSection={<PaperPlaneTiltIcon aria-hidden />}
          onClick={() => void send()}
        >
          {runActive ? 'Continue Run' : 'Send'}
        </Button>
      )}
      {blocked && <Text role="alert">{blocked}</Text>}
    </Stack>
  )
}

function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: ConversationViewProps['onConversationChange'],
  onConversationDeleted?: ConversationViewProps['onConversationDeleted']
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [draftTarget, setDraftTarget] = useState<ConversationModelTarget | null>(null)
  const [planningAccepted, setPlanningAccepted] = useState(false)
  const creatingRef = useRef(false)
  const draftingRef = useRef(false)

  const request = useCallback(
    async (input: ConversationRequest): Promise<void> => {
      setError(null)
      try {
        const reply = await window.api.conversations.request(input)
        if (reply.ok) {
          if (reply.planningAccepted !== undefined) setPlanningAccepted(reply.planningAccepted)
          const affectsSelection =
            input.action === 'send' ||
            input.action === 'stop' ||
            (input.action === 'list' && conversationId === null && !draftingRef.current) ||
            (input.action === 'read' && 'conversationId' in input)
          if (input.action === 'send' && reply.conversation) {
            draftingRef.current = false
            setDraftTarget(null)
          }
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
          if (input.action === 'delete') onConversationDeleted?.(input.conversationId)
          if (input.action === 'delete' && input.conversationId === conversationId)
            onConversationChange({ conversationId: null, projectId: projectId ?? null })
        } else setError(reply.error)
      } catch {
        setError('Conversation controls are unavailable. Open this application in Electron.')
      }
    },
    [conversationId, onConversationChange, onConversationDeleted, projectId]
  )

  useEffect(() => {
    draftingRef.current = false
    const reset = setTimeout(() => setDraftTarget(null), 0)
    return () => clearTimeout(reset)
  }, [projectId])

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
    planningAccepted,
    target: conversation?.target ?? draftTarget,
    create: () => {
      draftingRef.current = true
      setDraftTarget(null)
      setConversation(null)
      setError(null)
      onConversationChange({ conversationId: null, projectId: projectId ?? null })
      return Promise.resolve()
    },
    remove: (conversationId) => request({ action: 'delete', conversationId }),
    promote: (turnId) =>
      conversation
        ? request({ action: 'promote', conversationId: conversation.id, turnId })
        : Promise.resolve(),
    acceptPlanning: () =>
      conversation
        ? request({ action: 'acceptPlanning', conversationId: conversation.id })
        : Promise.resolve(),
    startImplementation: (profile) =>
      conversation
        ? request({ action: 'startImplementation', conversationId: conversation.id, profile })
        : Promise.resolve(),
    pauseImplementation: () =>
      conversation
        ? request({ action: 'pauseImplementation', conversationId: conversation.id })
        : Promise.resolve(),
    resumeImplementation: () =>
      conversation
        ? request({ action: 'resumeImplementation', conversationId: conversation.id })
        : Promise.resolve(),
    cancelImplementation: () =>
      conversation
        ? request({ action: 'cancelImplementation', conversationId: conversation.id })
        : Promise.resolve(),
    finishImplementation: () =>
      conversation
        ? request({ action: 'finishImplementation', conversationId: conversation.id })
        : Promise.resolve(),
    rerunChecks: () =>
      conversation
        ? request({ action: 'rerunChecks', conversationId: conversation.id })
        : Promise.resolve(),
    respondToPermission: (activityId, decision) =>
      conversation
        ? request({
            action: 'respondToPermission',
            conversationId: conversation.id,
            activityId,
            decision
          })
        : Promise.resolve(),
    rename: (conversationId, title) => request({ action: 'rename', conversationId, title }),
    select: (conversationId) => {
      draftingRef.current = false
      setDraftTarget(null)
      return request({ action: 'read', conversationId })
    },
    selectTarget: (target) => {
      if (conversation)
        return request({ action: 'selectTarget', conversationId: conversation.id, target })
      draftingRef.current = true
      setDraftTarget(target)
      return Promise.resolve()
    },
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
            : { action: 'send', projectId, prompt, target: draftTarget ?? undefined }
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

interface ModelTargetHeaderProps {
  active: boolean
  disabled: boolean
  onSelect: (target: ConversationModelTarget) => Promise<void>
  login: () => Promise<void>
  refresh: (id: ProviderId) => Promise<void>
  selected: ConversationModelTarget | null
  statuses: ProviderStatus[]
}

function ModelTargetHeader(props: ModelTargetHeaderProps): React.JSX.Element {
  const { active, disabled, onSelect, login, refresh, selected, statuses } = props
  const provider = statuses.find(({ id }) => id === selected?.providerId)
  const model = provider?.models.find(({ id }) => id === selected?.modelId)
  const targets = statuses.flatMap((status) =>
    status.available
      ? status.models.map((model) => ({
          providerId: status.id,
          modelId: model.id,
          name: `${model.name} · ${providerNames[status.id]}`,
          efforts: model.efforts,
          defaultEffort: model.defaultEffort
        }))
      : []
  )
  const unavailable = !!selected && (!provider?.available || !model)
  const allowance = provider ? allowanceUsedPercent(provider) : null

  return (
    <Stack gap="xs">
      <ModelTargetSelect
        active={active}
        disabled={disabled}
        id="conversation-model-target"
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

function ExecutionProfileControl({
  active,
  onStartImplementation,
  proposal,
  target
}: {
  active: boolean
  onStartImplementation: (profile: ExecutionProfile) => Promise<void>
  proposal: ExecutionProposal | null
  target: ConversationModelTarget | null
}): React.JSX.Element {
  const [wallClockMinutes, setWallClockMinutes] = useState(
    proposal?.executionLimits.wallClockMinutes ?? 90
  )
  return (
    <Stack gap="xs">
      <Text fw={600}>Implementation Run</Text>
      {proposal && (
        <Text size="sm">
          Suggested: {proposal.modelCategory} model, {proposal.reasoningEffort} reasoning,{' '}
          {proposal.executionLimits.wallClockMinutes} minutes
        </Text>
      )}
      <Text size="sm">
        Model Target: {target?.modelId ?? 'none'} · Reasoning effort: {target?.effort ?? 'default'}
      </Text>
      <NumberInput
        classNames={{ input: 'bg-background text-foreground border-foreground-secondary' }}
        label="Wall-clock limit (minutes)"
        max={10_080}
        min={1}
        onChange={(value) => setWallClockMinutes(Number(value) || 1)}
        value={wallClockMinutes}
      />
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={active || !target}
        onClick={() =>
          target &&
          void onStartImplementation({
            target,
            accessScope: 'workspace-write',
            interactionMode: 'autonomous',
            executionLimits: { wallClockMinutes }
          })
        }
      >
        Start Implementation Run
      </Button>
    </Stack>
  )
}

function ImplementationResults({ workItem }: { workItem: WorkItemData }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={600}>Implementation results</Text>
      {workItem.implementationRuns
        .filter(({ stageResult }) => stageResult)
        .map((run) => (
          <Stack key={run.id} gap="xs">
            <Text size="sm">Run {implementationRunDisplayName(run.id)}</Text>
            <AssistantMarkdown content={run.stageResult!.content} />
            <Text size="sm">
              Changed files: {run.stageResult!.changedFiles.join(', ') || 'none'}
            </Text>
            <Text fw={600} size="sm">
              Committed changes
            </Text>
            <GitDiff diff={run.stageResult!.committedDiff} empty="No committed changes." />
            <Text fw={600} size="sm">
              Uncommitted changes
            </Text>
            <GitDiff diff={run.stageResult!.workingTreeDiff} empty="No uncommitted changes." />
            {run.actionLedger.map((entry, index) => (
              <Text key={`${entry.timestamp}-${index}`} size="sm">
                {entry.type}: {entry.title} · {entry.status}
                {entry.exitCode === undefined ? '' : ` · exit ${entry.exitCode}`}
              </Text>
            ))}
          </Stack>
        ))}
    </Stack>
  )
}

function RerunChecksButton({
  disabled,
  onRerun
}: {
  disabled: boolean
  onRerun: () => Promise<void>
}): React.JSX.Element {
  const [running, setRunning] = useState(false)

  return (
    <Button
      className="!bg-background-secondary !text-foreground"
      disabled={disabled || running}
      onClick={async () => {
        setRunning(true)
        try {
          await onRerun()
        } finally {
          setRunning(false)
        }
      }}
    >
      {running ? 'Running checks...' : 'Re-run checks'}
    </Button>
  )
}

function PromotionControls({
  acceptPlanning,
  active,
  onRerunChecks,
  onStartImplementation,
  planningAccepted,
  projectHasChecks,
  runInProgress,
  target,
  workItem,
  onWorkItemsChange
}: {
  acceptPlanning: () => Promise<void>
  active: boolean
  onRerunChecks: () => Promise<void>
  onStartImplementation: (profile: ExecutionProfile) => Promise<void>
  planningAccepted: boolean
  projectHasChecks: boolean
  runInProgress: boolean
  target: ConversationModelTarget | null
  workItem: WorkItemData | null
  onWorkItemsChange: () => Promise<void>
}): React.JSX.Element {
  const implementationPlanAccepted = workItem?.timeline.some(
    ({ type }) => type === 'implementation_plan_accepted'
  )
  const implementationComplete = workItem?.implementationRuns.some(
    ({ status }) => status === 'completed'
  )
  return (
    <Stack gap="xs">
      {workItem && <Text>Conversation is bound to Work Item {workItem.name}.</Text>}
      <Button
        disabled={planningAccepted || (!workItem?.promotion && !workItem?.description.trim())}
        onClick={async () => {
          await acceptPlanning()
          await onWorkItemsChange()
        }}
      >
        {planningAccepted
          ? 'Planning accepted'
          : workItem?.promotion
            ? 'Accept Planning result'
            : 'Accept Work Item description as Planning result'}
      </Button>
      {workItem?.manualPlanningResult && (
        <Text size="sm">Accepted Planning result: {workItem.manualPlanningResult.content}</Text>
      )}
      {planningAccepted && workItem?.promotion && (
        <Text size="sm">Accepted Planning result: {workItem.promotion.planningResult.content}</Text>
      )}
      {workItem?.implementationRuns.some(({ stageResult }) => stageResult) && (
        <ImplementationResults workItem={workItem} />
      )}
      {workItem &&
        ['implementation_complete', 'checks_failed'].includes(
          getWorkItemLifecycle(workItem.timeline)
        ) && <RerunChecksButton disabled={!projectHasChecks} onRerun={onRerunChecks} />}
      {workItem?.workspace && (
        <Text size="sm">
          Worktree: {workItem.workspace.branch} from {workItem.workspace.baseCommit.slice(0, 12)}
        </Text>
      )}
      {implementationPlanAccepted && workItem && !runInProgress && !implementationComplete && (
        <ExecutionProfileControl
          active={active}
          onStartImplementation={onStartImplementation}
          proposal={
            workItem.implementationRuns.length
              ? null
              : getCurrentExecutionProposal(workItem.timeline)
          }
          target={target}
        />
      )}
    </Stack>
  )
}

export default function ConversationView(props: ConversationViewProps): React.JSX.Element {
  const {
    conversationId,
    onConversationChange,
    onConversationDeleted,
    onWorkItemsChange,
    project
  } = props
  const {
    active,
    acceptPlanning,
    startImplementation,
    pauseImplementation,
    resumeImplementation,
    cancelImplementation,
    finishImplementation,
    rerunChecks,
    respondToPermission,
    conversation,
    conversations,
    create,
    error,
    projectLocked,
    planningAccepted,
    promote,
    remove,
    rename,
    select,
    selectTarget,
    send,
    stop,
    target
  } = useConversation(project?.id, conversationId, onConversationChange, onConversationDeleted)
  const { login, refresh, statuses } = useProviderStatuses()
  const [skills, setSkills] = useState<ConversationSkill[]>([])
  const [workItem, setWorkItem] = useState<WorkItemData | null>(null)
  const refreshWorkItem = useCallback(async (): Promise<void> => {
    const reply = await window.api.projects.request({ action: 'state' })
    if (reply.ok)
      setWorkItem(reply.workItems.find(({ id }) => id === conversation?.workItemId) ?? null)
  }, [conversation?.workItemId])
  useEffect(() => {
    const initial = setTimeout(() => void refreshWorkItem(), 0)
    return () => clearTimeout(initial)
  }, [refreshWorkItem])
  useEffect(() => {
    if (!project) return
    let cancelled = false
    const unsubscribe = window.api.conversations.onSkills((event) => {
      if (
        event.projectId === project.id &&
        event.target?.providerId === target?.providerId &&
        event.target?.modelId === target?.modelId &&
        event.target?.effort === target?.effort
      )
        setSkills(event.skills)
    })
    void window.api.conversations
      .request(
        conversationId
          ? { action: 'listSkills', conversationId }
          : { action: 'listSkills', projectId: project.id, target: target ?? undefined }
      )
      .then((reply) => {
        if (!cancelled && reply.ok && reply.skills) setSkills(reply.skills)
      })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [conversationId, project, target])
  const selectedProvider = statuses.find(({ id }) => id === target?.providerId)
  const selectedModel = selectedProvider?.models.some(({ id }) => id === target?.modelId)
  const run = conversation?.implementationRun
  const runActive = run?.status === 'active'
  const runInProgress =
    run?.status === 'starting' || run?.status === 'active' || run?.status === 'paused'
  const implementationComplete = workItem?.implementationRuns.some(
    ({ status }) => status === 'completed'
  )
  const implementationPlanAccepted = workItem?.timeline.some(
    ({ type }) => type === 'implementation_plan_accepted'
  )
  const blocked =
    conversation?.workItemId && implementationPlanAccepted && !runActive
      ? implementationComplete
        ? 'Implementation is complete.'
        : run?.status === 'paused'
          ? 'Resume the Implementation Run before sending.'
          : 'Start an Implementation Run before sending to this Work Item.'
      : (conversation || target) && (!target || !selectedProvider?.available || !selectedModel)
        ? 'Select an available Model Target before sending.'
        : null
  const stage = workItem ? getWorkItemLifecycle(workItem.timeline) : null

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <ConversationHeader {...props} locked={projectLocked} />
        {conversation?.implementationRun && (
          <Text size="sm">
            {workItem ? `Work Item ${workItem.name}` : 'Loading Work Item…'} ·{' '}
            {stage ?? 'Implementation'} · Run{' '}
            {implementationRunDisplayName(conversation.implementationRun.id)} ·{' '}
            {conversation.implementationRun.status} ·{' '}
            {conversation.implementationRun.profile.target.modelId} ·{' '}
            {conversation.implementationRun.profile.target.effort ?? 'default effort'} ·{' '}
            {conversation.implementationRun.profile.executionLimits.wallClockMinutes} minutes
          </Text>
        )}
        {runInProgress && (
          <Group>
            {run?.status === 'paused' && (
              <Button
                onClick={() =>
                  void resumeImplementation().then(async () => {
                    await onWorkItemsChange()
                    await refreshWorkItem()
                  })
                }
              >
                Resume Run
              </Button>
            )}
            {runActive && !active && (
              <Button
                className="!bg-background-secondary !text-foreground"
                onClick={async () => {
                  await finishImplementation()
                  await onWorkItemsChange()
                  await refreshWorkItem()
                }}
              >
                Finish Run
              </Button>
            )}
            <Button
              className="bg-danger text-foreground hover:!bg-danger"
              onClick={() =>
                void cancelImplementation().then(async () => {
                  await onWorkItemsChange()
                  await refreshWorkItem()
                })
              }
            >
              Cancel Run
            </Button>
          </Group>
        )}
        <ConversationHistory
          activeId={conversation?.id}
          conversations={conversations}
          onCreate={create}
          onDelete={remove}
          onRename={rename}
          onSelect={select}
        />
        <ModelTargetHeader
          active={active || Boolean(runInProgress)}
          disabled={!project}
          login={login}
          onSelect={selectTarget}
          refresh={refresh}
          selected={target}
          statuses={statuses}
        />
        <Stack aria-live="polite">
          {conversation?.turns.map((turn) => (
            <Turn
              canPromote={!active && !conversation.workItemId && turn.status === 'completed'}
              key={turn.id}
              onPromote={async (turnId) => {
                await promote(turnId)
                await onWorkItemsChange()
              }}
              onPermission={respondToPermission}
              turn={turn}
            />
          ))}
        </Stack>
        {conversation?.workItemId && (
          <PromotionControls
            acceptPlanning={acceptPlanning}
            active={active}
            onStartImplementation={async (profile) => {
              await startImplementation(profile)
              await onWorkItemsChange()
              await refreshWorkItem()
            }}
            onRerunChecks={async () => {
              await rerunChecks()
              await onWorkItemsChange()
              await refreshWorkItem()
            }}
            onWorkItemsChange={async () => {
              await onWorkItemsChange()
              await refreshWorkItem()
            }}
            planningAccepted={planningAccepted}
            projectHasChecks={Boolean(project?.checks.length)}
            runInProgress={Boolean(runInProgress)}
            target={target}
            workItem={workItem}
          />
        )}
        <Text aria-atomic="true" aria-live="polite" className="sr-only" role="status">
          {active ? 'Codex is streaming a response.' : 'Codex is not streaming.'}
        </Text>
        {error && <Text role="alert">{error}</Text>}
        <Composer
          active={active}
          blocked={blocked}
          disabled={!project}
          onSend={send}
          onStop={
            runActive
              ? async () => {
                  await pauseImplementation()
                  await onWorkItemsChange()
                  await refreshWorkItem()
                }
              : stop
          }
          runActive={runActive}
          stopLabel={runActive ? 'Pause Run' : 'Stop'}
          skills={skills}
        />
      </Stack>
    </main>
  )
}
