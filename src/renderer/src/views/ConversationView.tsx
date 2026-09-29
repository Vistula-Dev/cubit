import { ActionIcon, Anchor, Badge, Button, Group, Stack, Text } from '@mantine/core'
import { CopyIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  isConversationTurnActive,
  type ConversationModelTarget,
  type Conversation,
  type ConversationRequest,
  type ConversationTurn,
  type ConversationPermission,
  type ConversationAttachment,
  type AvailableModelTarget,
  type PermissionDecision
} from '../../../shared/conversations'
import {
  providerIds,
  providerNames,
  type ProviderId,
  type ProviderRequest,
  type ProviderStatus
} from '../../../shared/providers'
import { AssistantMarkdown } from '../components/AssistantMarkdown'
import { ConversationActivityTimeline } from '../components/ConversationActivityTimeline'
import { ConversationComposer } from '../components/ConversationComposer'
import GitDiff from '../components/GitDiff'
import { parseGitDiff } from '../utils/parseGitDiff'
import type { Project } from '../models/Project'
import type { WorkItemData } from '../../../shared/projects'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle'

interface ConversationViewProps {
  conversationId: string | null
  onConversationChange: (selection: ConversationSelection) => void
  onOpenWorkItem: (workItemId: string) => void
  project?: Project
}

export interface ConversationSelection {
  conversationId: string | null
  projectId: string | null
}

interface ConversationController {
  active: boolean
  conversation: Conversation | null
  error: string | null
  target: ConversationModelTarget | null
  respondToPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  selectTarget: (target: ConversationModelTarget) => Promise<void>
  send: (
    prompt: string,
    options: {
      permission: ConversationPermission
      branch?: string
      confirmUnownedBranch?: boolean
      attachments: ConversationAttachment[]
    }
  ) => Promise<void>
  stop: () => Promise<void>
}

function TurnPrompt({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  if (turn.promptOrigin === 'user') return <AssistantMarkdown content={turn.prompt} />
  return (
    <details className="rounded-md border border-foreground-secondary bg-background-secondary p-2">
      <summary className="cursor-pointer text-sm text-foreground-secondary">
        Show injected prompt
      </summary>
      <AssistantMarkdown content={turn.prompt} />
    </details>
  )
}

function MessageActions({
  content,
  time,
  label,
  align = 'flex-start'
}: {
  content: string
  time: string
  label: 'user' | 'agent'
  align?: 'flex-start' | 'flex-end'
}): React.JSX.Element {
  return (
    <Group
      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
      justify={align}
      mt="xs"
    >
      <Text size="xs">
        {new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
      </Text>
      <ActionIcon
        aria-label={`Copy ${label} message as Markdown`}
        className="!text-foreground"
        onClick={() => void navigator.clipboard.writeText(content)}
        variant="subtle"
      >
        <CopyIcon />
      </ActionIcon>
    </Group>
  )
}

function TurnDiff({
  diff,
  onOpen
}: {
  diff: string
  onOpen: (diff: string, file?: string) => void
}): React.JSX.Element | null {
  const files = diff
    .split(/(?=^diff --git )/m)
    .filter((section) => section.startsWith('diff --git '))
    .map((section) => {
      const name = section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'
      const lines = parseGitDiff(section)
      return {
        name,
        added: lines.filter(({ kind }) => kind === 'addition').length,
        removed: lines.filter(({ kind }) => kind === 'deletion').length
      }
    })
  if (!files.length) return null
  return (
    <div className="mt-3 rounded-lg border border-foreground-secondary bg-background-secondary p-3">
      <Group justify="space-between">
        <Text fw={600}>
          {files.length} files changed +{files.reduce((sum, file) => sum + file.added, 0)} -
          {files.reduce((sum, file) => sum + file.removed, 0)}
        </Text>
        <Button className="!bg-foreground !text-background" onClick={() => onOpen(diff)} size="xs">
          Open diff
        </Button>
      </Group>
      {files.map((file) => (
        <Button
          key={file.name}
          className="!text-foreground"
          fullWidth
          justify="space-between"
          onClick={() => onOpen(diff, file.name)}
          variant="subtle"
        >
          {file.name}{' '}
          <span>
            +{file.added} -{file.removed}
          </span>
        </Button>
      ))}
    </div>
  )
}

function TurnActivity({
  turn,
  active,
  elapsedLabel,
  onPermission
}: {
  turn: ConversationTurn
  active: boolean
  elapsedLabel: string
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
}): React.JSX.Element {
  const activities = turn.activities
    .filter(({ type }) => type !== 'reasoning')
    .map((activity) =>
      activity.type === 'command' || activity.type === 'tool'
        ? { ...activity, detail: '' }
        : activity
    )
  const status =
    turn.activities.findLast(({ status }) => status === 'inProgress')?.title ?? 'Thinking...'
  return (
    <>
      {active ? (
        <>
          <Text c="dimmed" size="sm">
            Working for {elapsedLabel}
          </Text>
          <Text className="animate-pulse text-foreground-secondary" size="sm">
            {status}
          </Text>
          <ConversationActivityTimeline
            allowForRun={Boolean(turn.runId)}
            activities={activities.filter(({ status }) => status === 'pending')}
            onPermission={onPermission}
          />
        </>
      ) : (
        <details className="my-2 text-sm text-foreground-secondary">
          <summary className="cursor-pointer">Worked for {elapsedLabel}</summary>
          {activities.length > 0 ? (
            <ConversationActivityTimeline activities={activities} onPermission={onPermission} />
          ) : (
            <Text size="sm">No activity</Text>
          )}
        </details>
      )}
    </>
  )
}

function Turn({
  onPermission,
  onOpenDiff,
  turn
}: {
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  onOpenDiff: (diff: string, file?: string) => void
  turn: ConversationTurn
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  const elapsed = Math.max(
    0,
    Math.floor(((active ? now : Date.parse(turn.updatedAt)) - Date.parse(turn.createdAt)) / 1000)
  )
  const elapsedLabel = `${Math.floor(elapsed / 60)}min ${elapsed % 60}s`
  return (
    <Stack gap="md">
      <div className="group ml-auto max-w-[85%]">
        <div className="rounded-xl bg-background-secondary px-4 py-3 text-left">
          <TurnPrompt turn={turn} />
        </div>
        {turn.promptOrigin === 'user' && (
          <MessageActions
            align="flex-end"
            content={turn.prompt}
            label="user"
            time={turn.createdAt}
          />
        )}
      </div>
      <div className="group">
        <TurnActivity
          active={active}
          elapsedLabel={elapsedLabel}
          onPermission={onPermission}
          turn={turn}
        />
        {turn.assistantText ? (
          <AssistantMarkdown content={turn.assistantText} />
        ) : (
          !active && <Text>{turn.status === 'failed' ? 'Turn failed.' : 'No response.'}</Text>
        )}
        {!active && turn.diff && <TurnDiff diff={turn.diff} onOpen={onOpenDiff} />}
        {turn.error && <Text role="alert">{turn.error}</Text>}
        {!active && turn.assistantText && (
          <MessageActions content={turn.assistantText} label="agent" time={turn.updatedAt} />
        )}
      </div>
    </Stack>
  )
}

function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: ConversationViewProps['onConversationChange']
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draftTarget, setDraftTarget] = useState<ConversationModelTarget | null>(null)
  const creatingRef = useRef(false)

  const request = useCallback(
    async (input: ConversationRequest): Promise<void> => {
      setError(null)
      try {
        const reply = await window.api.conversations.request(input)
        if (!reply.ok) throw new Error(reply.error)
        if (reply.conversation) {
          setConversation(reply.conversation)
          if (input.action === 'send')
            onConversationChange({
              conversationId: reply.conversation.id,
              projectId: reply.conversation.projectId
            })
        }
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Conversation controls are unavailable. Open this application in Electron.'
        )
        if (input.action === 'send') throw cause
      }
    },
    [onConversationChange]
  )

  useEffect(() => {
    const reset = setTimeout(() => {
      setConversation(null)
      setDraftTarget(null)
    }, 0)
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.projectId === projectId && (next.id === conversationId || creatingRef.current))
        setConversation(next)
    })
    const initial = setTimeout(() => {
      if (conversationId) void request({ action: 'read', conversationId })
    }, 0)
    return () => {
      clearTimeout(reset)
      clearTimeout(initial)
      unsubscribe()
    }
  }, [conversationId, projectId, request])

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    error,
    target: conversation?.target ?? draftTarget,
    respondToPermission: (activityId, decision) =>
      conversation
        ? request({
            action: 'respondToPermission',
            conversationId: conversation.id,
            activityId,
            decision
          })
        : Promise.resolve(),
    selectTarget: (target) => {
      if (conversation)
        return request({ action: 'selectTarget', conversationId: conversation.id, target })
      setDraftTarget(target)
      return Promise.resolve()
    },
    send: async (prompt, options) => {
      if (!projectId) return
      const selectedId = conversationId ?? conversation?.id
      creatingRef.current = !selectedId
      try {
        await request(
          selectedId
            ? { action: 'send', conversationId: selectedId, prompt, ...options }
            : { action: 'send', projectId, prompt, target: draftTarget ?? undefined, ...options }
        )
      } finally {
        creatingRef.current = false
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

function ConversationHeader({
  conversation,
  workItem,
  stage,
  onOpenWorkItem
}: {
  conversation: Conversation | null
  workItem: WorkItemData | null
  stage: string | null
  onOpenWorkItem: (workItemId: string) => void
}): React.JSX.Element {
  const label =
    stage === 'implementing' || stage === 'implementation_pending'
      ? 'Implementation'
      : stage === 'review'
        ? 'Review'
        : 'Planning'
  const color =
    label === 'Implementation'
      ? '!bg-kanban-running'
      : label === 'Review'
        ? '!bg-kanban-review'
        : '!bg-kanban-planning'
  return (
    <Stack gap={4}>
      <Text component="h1" fw={600} size="lg">
        {conversation?.title ?? 'New Conversation'}
      </Text>
      <Group gap="xs">
        {workItem && (
          <>
            <Anchor
              className="!text-foreground-secondary hover:!text-foreground"
              href={`#work-item-${workItem.id}`}
              onClick={(event) => {
                event.preventDefault()
                onOpenWorkItem(workItem.id)
              }}
              size="sm"
            >
              {workItem.name}
            </Anchor>
            <Text aria-hidden c="dimmed" size="sm">
              ·
            </Text>
          </>
        )}
        <Badge
          className={`${color} !text-foreground !normal-case [font-variant:small-caps]`}
          size="lg"
        >
          {label.toLowerCase()}
        </Badge>
      </Group>
    </Stack>
  )
}

export default function ConversationView({
  conversationId,
  onConversationChange,
  onOpenWorkItem,
  project
}: ConversationViewProps): React.JSX.Element {
  const { active, respondToPermission, conversation, error, selectTarget, send, stop, target } =
    useConversation(project?.id, conversationId, onConversationChange)
  const { statuses } = useProviderStatuses()
  const [diffView, setDiffView] = useState<{ diff: string; file?: string } | null>(null)
  const [workItem, setWorkItem] = useState<WorkItemData | null>(null)
  useEffect(() => {
    let cancelled = false
    void window.api.projects.request({ action: 'state' }).then((reply) => {
      if (!cancelled && reply.ok)
        setWorkItem(reply.workItems.find(({ id }) => id === conversation?.workItemId) ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [conversation?.workItemId])
  const selectedProvider = statuses.find(({ id }) => id === target?.providerId)
  const selectedModel = selectedProvider?.models.some(({ id }) => id === target?.modelId)
  const run = conversation?.implementationRun
  const runActive = run?.status === 'active'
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
  const targets: AvailableModelTarget[] = statuses.flatMap((status) =>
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

  return (
    <main className="mx-auto flex w-full max-w-7xl gap-4">
      <div className="min-w-0 flex-1">
        <Stack>
          <ConversationHeader
            conversation={conversation}
            onOpenWorkItem={onOpenWorkItem}
            stage={stage}
            workItem={workItem}
          />
          <Stack aria-live="polite">
            {conversation?.turns.map((turn) => (
              <Turn
                key={turn.id}
                onPermission={respondToPermission}
                onOpenDiff={(diff, file) => setDiffView({ diff, file })}
                turn={turn}
              />
            ))}
          </Stack>
          <Text aria-atomic="true" aria-live="polite" className="sr-only" role="status">
            {active ? 'Codex is streaming a response.' : 'Codex is not streaming.'}
          </Text>
          {error && <Text role="alert">{error}</Text>}
          <ConversationComposer
            active={active}
            blocked={blocked}
            defaultPermission={
              run?.profile.accessScope === 'workspace-write'
                ? run.profile.interactionMode === 'supervised'
                  ? 'alwaysAsk'
                  : 'allowAll'
                : 'restricted'
            }
            disabled={!project}
            projectId={project?.id}
            workItemId={conversation?.workItemId ?? null}
            target={target}
            targets={targets}
            onTarget={selectTarget}
            onSend={send}
            onStop={stop}
          />
        </Stack>
      </div>
      {diffView && (
        <aside
          aria-label="Git diff viewer"
          className="max-h-screen w-1/2 min-w-0 overflow-y-auto rounded-lg bg-background-secondary p-3"
        >
          <Group justify="space-between">
            <Text fw={600}>Git diff</Text>
            <Button
              className="!bg-background !text-foreground"
              onClick={() => setDiffView(null)}
              size="xs"
            >
              Close
            </Button>
          </Group>
          {diffView.diff
            .split(/(?=^diff --git )/m)
            .filter(Boolean)
            .map((section, index) => (
              <div
                key={index}
                ref={
                  section.includes(` b/${diffView.file}\n`)
                    ? (node) => node?.scrollIntoView({ block: 'start' })
                    : undefined
                }
              >
                <GitDiff diff={section} empty="No diff." />
              </div>
            ))}
        </aside>
      )}
    </main>
  )
}
