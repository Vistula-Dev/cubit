import { getReviewMessage } from '../../../shared/review'
import { ReviewChecks } from '../components/ReviewChecks'
import { ReviewActions } from '../components/ReviewActions'
import { DiffCounts } from '../components/DiffCounts'
import { ImplementationActions } from '../components/ImplementationActions'
import { PlanningEstimate } from '../components/PlanningEstimate'
import { PlanActionGroup, RetryConversationButton } from '../components/ImplementationPlans'
import { usePlanningContext } from '../utils/usePlanningContext'
import {
  canContinuePlanning,
  getPlanningProposal,
  getPlanningMessage,
  isPlanningEstimatePending
} from '../../../shared/planning'
import { useTabActive, useTabValue } from '../components/tabContext'
import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Stack,
  Text,
  Tooltip
} from '@mantine/core'
import {
  ArrowClockwiseIcon,
  ArrowDownIcon,
  BookmarkSimpleIcon,
  CopyIcon,
  PaperclipIcon
} from '@phosphor-icons/react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import { ConversationMethod } from '../components/ConversationMethod'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle'
import { ConversationComposer } from '../components/ConversationComposer'
import { SavedAttachmentPreview } from '../components/ConversationSupport'
import { AttachmentPreview } from '../components/AttachmentPreview'
import { useSupportingPanel } from '../components/supportingPanelContext'
import GitDiff from '../components/GitDiff'
import { parseGitDiff } from '../utils/parseGitDiff'
import { formatMessageTimestamp } from '../utils/formatMessageTimestamp'
import type { Project } from '../models/Project'
import type { WorkItemData } from '../../../shared/projects'

interface ConversationViewProps {
  conversationId: string | null
  onConversationChange: (selection: ConversationSelection) => void
  onOpenWorkItem: (workItemId: string) => void
  disabled?: boolean
  onSaveFinding?: (turn: ConversationTurn) => void
  resultActions?: React.ReactNode
  advisory?: boolean
  source?: { turnId: string; messageId: string }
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
  restartMethod: () => Promise<void>
}

function ConversationScrollArea({
  children,
  followKey
}: {
  children: React.ReactNode
  followKey?: string
}): React.JSX.Element {
  const scroll = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const active = useTabActive()
  const [savedScroll, setSavedScroll] = useTabValue<number | null>('conversation-scroll', null)
  const [awayFromBottom, setAwayFromBottom] = useTabValue('conversation-away-from-bottom', false)
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (!active || !scroll.current || restored.current || savedScroll === null || !followKey) return
    scroll.current.scrollTop = savedScroll
    restored.current = true
  }, [active, savedScroll, followKey])
  useLayoutEffect(() => {
    if (active && scroll.current && !awayFromBottom)
      scroll.current.scrollTop = scroll.current.scrollHeight
  }, [active, awayFromBottom, followKey])
  useEffect(() => {
    if (!active || !scroll.current || !content.current) return
    const viewport = scroll.current
    const observer = new ResizeObserver(() => {
      if (!awayFromBottom) viewport.scrollTop = viewport.scrollHeight
    })
    observer.observe(viewport)
    observer.observe(content.current)
    return () => observer.disconnect()
  }, [active, awayFromBottom])
  return (
    <div className="relative min-h-0 flex-1">
      <Stack
        aria-label="Conversation messages"
        className="h-full overflow-y-auto pr-1.5"
        onScroll={(event) => {
          const node = event.currentTarget
          if (!active) return
          setSavedScroll(node.scrollTop)
          setAwayFromBottom(node.scrollHeight - node.scrollTop - node.clientHeight > 48)
        }}
        ref={scroll}
        role="region"
      >
        <Stack className="shrink-0" ref={content}>
          {children}
        </Stack>
      </Stack>
      {awayFromBottom && (
        <ActionIcon
          aria-label="Scroll to latest message"
          className="absolute bottom-8 left-1/2 -translate-x-1/2 !bg-background-secondary !text-foreground-secondary hover:!bg-background-secondary/80"
          onClick={() =>
            scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' })
          }
          radius="xl"
          size="lg"
          variant="subtle"
        >
          <ArrowDownIcon aria-hidden size={18} />
        </ActionIcon>
      )}
    </div>
  )
}

function TurnPrompt({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  if (turn.promptOrigin === 'user')
    return <AssistantMarkdown className="chat-content" content={turn.prompt} />
  return (
    <details>
      <summary className="cursor-pointer text-sm text-foreground-secondary">
        Show injected prompt
      </summary>
      <AssistantMarkdown className="chat-content" content={turn.prompt} />
    </details>
  )
}

function MessageActions({
  content,
  time,
  label,
  align = 'flex-start',
  onSaveFinding
}: {
  content: string
  time: string
  label: 'user' | 'agent'
  align?: 'flex-start' | 'flex-end'
  onSaveFinding?: () => void
}): React.JSX.Element {
  return (
    <Group
      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
      justify={align}
      mt="xs"
    >
      <Text size="xs">{formatMessageTimestamp(time)}</Text>
      <ActionIcon
        aria-label={`Copy ${label} message as Markdown`}
        className="!text-foreground"
        onClick={() => void navigator.clipboard.writeText(content)}
        variant="subtle"
      >
        <CopyIcon />
      </ActionIcon>
      {onSaveFinding && (
        <Tooltip label="Save finding">
          <ActionIcon
            aria-label="Save finding"
            className="sidebar-button"
            variant="subtle"
            onClick={onSaveFinding}
          >
            <BookmarkSimpleIcon />
          </ActionIcon>
        </Tooltip>
      )}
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
  const added = files.reduce((sum, file) => sum + file.added, 0)
  const removed = files.reduce((sum, file) => sum + file.removed, 0)
  return (
    <div className="mt-3 rounded-lg border border-foreground-secondary bg-background-secondary p-3">
      <Group justify="space-between">
        <Group gap="xs">
          <Text fw={600}>
            {files.length} {files.length === 1 ? 'file' : 'files'} changed
          </Text>
          <DiffCounts added={added} removed={removed} />
        </Group>
        <Button className="!bg-foreground !text-background" onClick={() => onOpen(diff)} size="xs">
          Open diff
        </Button>
      </Group>
      {files.map((file) => (
        <Button
          key={file.name}
          className="!text-foreground"
          classNames={{ inner: '!w-full', label: '!flex !w-full !justify-between !gap-3' }}
          fullWidth
          onClick={() => onOpen(diff, file.name)}
          variant="subtle"
        >
          <span className="truncate text-left">{file.name}</span>
          <DiffCounts added={file.added} removed={file.removed} />
        </Button>
      ))}
    </div>
  )
}

function DiffPreview({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
  return (
    <>
      {diff
        .split(/(?=^diff --git )/m)
        .filter(Boolean)
        .map((section, index) => {
          const name = section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'
          return (
            <div
              key={index}
              className="mb-4 min-w-0"
              ref={file === name ? (node) => node?.scrollIntoView({ block: 'start' }) : undefined}
            >
              <GitDiff diff={section} empty="No diff." fileName={name} />
            </div>
          )
        })}
    </>
  )
}

function TurnTimer({ elapsedLabel }: { elapsedLabel: string }): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <Loader size="xs" color="var(--color-foreground-secondary)" aria-hidden />
      <Text className="!text-foreground-secondary tabular-nums" size="sm">
        Working for {elapsedLabel}
      </Text>
    </Group>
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
          <TurnTimer elapsedLabel={elapsedLabel} />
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

function TurnResponse({
  turn,
  conversation,
  onOpenDiff,
  onSaveFinding
}: {
  onSaveFinding?: (turn: ConversationTurn) => void
  turn: ConversationTurn
  conversation?: Conversation
  onOpenDiff: (diff: string, file?: string) => void
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const planning = conversation && !turn.runId
  const assistantText = planning
    ? getPlanningMessage(turn)
    : conversation?.purpose === 'review'
      ? getReviewMessage(turn.assistantText)
      : turn.assistantText
  return (
    <>
      {assistantText ? (
        <AssistantMarkdown
          className="chat-content"
          content={assistantText}
          citations={turn.citations}
        />
      ) : (
        !active && <Text>{turn.status === 'failed' ? 'Turn failed.' : 'No response.'}</Text>
      )}
      {!active && turn.diff && <TurnDiff diff={turn.diff} onOpen={onOpenDiff} />}
      {turn.error && <Text role="alert">{turn.error}</Text>}
      {!active && assistantText && (
        <MessageActions
          content={assistantText}
          label="agent"
          time={turn.updatedAt}
          onSaveFinding={
            onSaveFinding && turn.status === 'completed' ? () => onSaveFinding(turn) : undefined
          }
        />
      )}
    </>
  )
}

const Turn = memo(function Turn({
  onPermission,
  onOpenDiff,
  onOpenAttachment,
  turn,
  conversation,
  onSaveFinding,
  sourceMessageId
}: {
  sourceMessageId?: string
  onSaveFinding?: (turn: ConversationTurn) => void
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  onOpenDiff: (diff: string, file?: string) => void
  onOpenAttachment: (turnId: string, index: number, name: string) => void
  turn: ConversationTurn
  conversation?: Conversation
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const sourceRole = turn.messages.find((message) => message.id === sourceMessageId)?.role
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
        <div
          data-source-message={sourceRole === 'user' ? sourceMessageId : undefined}
          className={`rounded-xl bg-background-secondary px-4 py-3 text-left ${sourceRole === 'user' ? 'ring-1 ring-foreground-secondary' : ''}`}
        >
          <TurnPrompt turn={turn} />
        </div>
        {turn.attachmentNames.length > 0 && (
          <Group gap="xs" justify="flex-end" mt="xs">
            {turn.attachmentNames.map((name, index) => (
              <Anchor
                key={`${index}-${name}`}
                className="!max-w-full !text-foreground-secondary hover:!text-foreground"
                component="button"
                onClick={() => onOpenAttachment(turn.id, index, name)}
                size="xs"
              >
                <span className="inline-flex items-center gap-1 break-all text-left">
                  <PaperclipIcon className="shrink-0" size={14} />
                  {name}
                </span>
              </Anchor>
            ))}
          </Group>
        )}
        {turn.promptOrigin === 'user' && (
          <MessageActions
            align="flex-end"
            content={turn.prompt}
            label="user"
            time={turn.createdAt}
          />
        )}
      </div>
      <div
        className={`group rounded-sm ${sourceRole === 'assistant' ? 'ring-1 ring-foreground-secondary' : ''}`}
        data-source-message={sourceRole === 'assistant' ? sourceMessageId : undefined}
      >
        <ConversationMethod method={turn.method} />
        <TurnActivity
          active={active}
          elapsedLabel={elapsedLabel}
          onPermission={onPermission}
          turn={turn}
        />
        <TurnResponse
          onSaveFinding={onSaveFinding}
          turn={turn}
          conversation={conversation}
          onOpenDiff={onOpenDiff}
        />
      </div>
    </Stack>
  )
})

function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: ConversationViewProps['onConversationChange']
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const currentConversation = useRef(conversation)
  const selectionChanged = useRef(onConversationChange)
  useEffect(() => {
    currentConversation.current = conversation
    selectionChanged.current = onConversationChange
  }, [conversation, onConversationChange])
  const [error, setError] = useState<string | null>(null)
  const [draftTarget, setDraftTarget] = useTabValue<ConversationModelTarget | null>(
    'conversation-target',
    null
  )
  const creatingRef = useRef(false)

  const request = useCallback((input: ConversationRequest): Promise<void> => {
    setError(null)
    return window.api.conversations
      .request(input)
      .then((reply) => {
        if (!reply.ok) throw new Error(reply.error)
        if (reply.conversation) {
          setConversation(reply.conversation)
          if (input.action === 'send')
            selectionChanged.current({
              conversationId: reply.conversation.id,
              projectId: reply.conversation.projectId
            })
        }
      })
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Conversation controls are unavailable. Open this application in Electron.'
        )
        if (input.action === 'send') throw cause
      })
  }, [])

  useEffect(() => {
    const reset = setTimeout(() => {
      setConversation((current) => (current?.id === conversationId ? current : null))
    }, 0)
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.id === conversationId || (next.projectId === projectId && creatingRef.current))
        setConversation(next)
    })
    const initial = setTimeout(() => {
      if (conversationId && currentConversation.current?.id !== conversationId)
        void request({ action: 'read', conversationId })
    }, 0)
    return () => {
      clearTimeout(reset)
      clearTimeout(initial)
      unsubscribe()
    }
  }, [conversationId, projectId, request])

  const respondToPermission = useCallback(
    (activityId: string, decision: PermissionDecision): Promise<void> =>
      conversation
        ? request({
            action: 'respondToPermission',
            conversationId: conversation.id,
            activityId,
            decision
          })
        : Promise.resolve(),
    [conversation, request]
  )

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    error,
    target: conversation?.target ?? draftTarget,
    respondToPermission,
    selectTarget: (target) => {
      if (conversation)
        return request({ action: 'selectTarget', conversationId: conversation.id, target })
      setDraftTarget(target)
      return Promise.resolve()
    },
    send: (prompt, options) => {
      if (!projectId && !conversationId) return Promise.resolve()
      const selectedId = conversationId ?? conversation?.id
      creatingRef.current = !selectedId
      return request(
        selectedId
          ? { action: 'send', conversationId: selectedId, prompt, ...options }
          : {
              action: 'send',
              projectId: projectId!,
              prompt,
              target: draftTarget ?? undefined,
              ...options
            }
      ).finally(() => {
        creatingRef.current = false
      })
    },
    restartMethod: () =>
      conversation
        ? request({ action: 'restartMethod', conversationId: conversation.id })
        : Promise.resolve(),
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
    stage === 'implementing' ? 'Implementation' : stage === 'review' ? 'Review' : 'Planning'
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
  project,
  advisory = false,
  onSaveFinding,
  resultActions,
  disabled = false,
  source
}: ConversationViewProps): React.JSX.Element {
  const {
    active,
    respondToPermission,
    conversation,
    error,
    selectTarget,
    send,
    stop,
    restartMethod,
    target
  } = useConversation(project?.id, conversationId, onConversationChange)
  const { show: showSupportingPanel } = useSupportingPanel()
  const { statuses } = useProviderStatuses()
  const sourceContainer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!source || !conversation) return
    const target = sourceContainer.current?.querySelector<HTMLElement>(
      `[data-source-message="${source.messageId}"]`
    )
    if (!target) return
    target.scrollIntoView({ block: 'center' })
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      target.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.025)' }, { transform: 'scale(1)' }],
        { duration: 600, easing: 'ease-out' }
      )
  }, [source, conversation])
  const panelVersion = useRef(0)
  const { workItem } = usePlanningContext(conversation)
  const review = conversation?.purpose === 'review'
  const implementation = conversation?.purpose === 'implementation'
  const governed = implementation || review
  const proposal = workItem && !governed ? getPlanningProposal(conversation, workItem) : null
  const planningBlocked = Boolean(
    workItem && !governed && !conversation?.implementationRun && !canContinuePlanning(workItem)
  )
  const estimatePending = workItem ? isPlanningEstimatePending(workItem) : false
  const selectedProvider = statuses.find(({ id }) => id === target?.providerId)
  const selectedModel = selectedProvider?.models.some(({ id }) => id === target?.modelId)
  const run = conversation?.reviewRun ?? conversation?.implementationRun
  const modelBlocked = Boolean(
    (conversation || target) && (!target || !selectedProvider?.available || !selectedModel)
  )
  const latestPlanningEvent = workItem?.timeline.findLast(
    ({ type }) => type === 'planning_requested' || type === 'planning_failed'
  )
  const methodFailure = (message: string | null | undefined): boolean =>
    Boolean(
      message &&
      (/^Selected skill .+ (?:is missing|is unavailable|changed)/.test(message) ||
        message.startsWith('This attempt pins a different method.') ||
        message.startsWith('Pinned method is unavailable:'))
    )
  const needsMethodRestart =
    methodFailure(error) ||
    methodFailure(conversation?.turns.at(-1)?.error) ||
    (latestPlanningEvent?.type === 'planning_failed' &&
      methodFailure(latestPlanningEvent.payload.message))
  const stage = review ? 'review' : implementation ? 'implementing' : 'planning'
  const reviewStarting = review && run?.status === 'starting'
  const targets = useMemo<AvailableModelTarget[]>(
    () =>
      statuses.flatMap((status) =>
        status.available
          ? status.models.map((model) => ({
              providerId: status.id,
              modelId: model.id,
              name: `${model.name} · ${providerNames[status.id]}`,
              efforts: model.efforts,
              defaultEffort: model.defaultEffort,
              capabilities: model.capabilities
            }))
          : []
      ),
    [statuses]
  )

  const openAttachment = useCallback(
    async (turnId: string, index: number, name: string): Promise<void> => {
      if (!conversation?.id) return
      showSupportingPanel({
        id: `attachment:${conversation.id}:${turnId}:${index}`,
        title: name,
        content: (
          <SavedAttachmentPreview conversationId={conversation.id} turnId={turnId} index={index} />
        )
      })
    },
    [conversation, showSupportingPanel]
  )

  const openDiff = useCallback(
    (diff: string, file?: string): void => {
      panelVersion.current++
      showSupportingPanel({
        title: 'Git diff',
        content: <DiffPreview key={panelVersion.current} diff={diff} file={file} />
      })
    },
    [showSupportingPanel]
  )

  return (
    <main className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col">
      <ConversationScrollArea
        key={conversation?.id ?? conversationId ?? 'new'}
        followKey={conversation?.updatedAt}
      >
        {!advisory && (
          <ConversationHeader
            conversation={conversation}
            onOpenWorkItem={onOpenWorkItem}
            stage={stage}
            workItem={workItem}
          />
        )}
        {workItem && !governed && <PlanningEstimate workItem={workItem} />}
        {workItem && review && <ReviewChecks timeline={workItem.timeline} />}
        <Stack aria-live="polite" ref={sourceContainer}>
          {conversation?.turns.map((turn) => (
            <div key={turn.id} data-turn-id={turn.id}>
              <Turn
                key={turn.id}
                conversation={workItem && conversation ? conversation : undefined}
                onPermission={respondToPermission}
                onOpenDiff={openDiff}
                onOpenAttachment={openAttachment}
                turn={turn}
                onSaveFinding={onSaveFinding}
                sourceMessageId={source?.turnId === turn.id ? source.messageId : undefined}
              />
            </div>
          ))}
        </Stack>
        <Text aria-atomic="true" aria-live="polite" className="sr-only" role="status">
          {active ? 'Codex is streaming a response.' : 'Codex is not streaming.'}
        </Text>
        {error && <Text role="alert">{error}</Text>}
      </ConversationScrollArea>
      <section
        aria-label="Message composer"
        className={`mt-4 flex min-h-0 flex-col [&_[role=textbox]]:max-h-40 [&_[role=textbox]]:overflow-y-auto ${workItem ? 'max-h-[50%] shrink-0 overflow-y-auto' : ''}`}
      >
        {conversation && proposal && (
          <PlanActionGroup conversation={conversation} proposalId={proposal.id} />
        )}
        {workItem &&
          !governed &&
          !run &&
          !planningBlocked &&
          ['failed', 'interrupted'].includes(conversation?.turns.at(-1)?.status ?? '') && (
            <RetryConversationButton
              disabled={active || estimatePending || modelBlocked}
              retry={() =>
                send(
                  'Please retry the interrupted planning turn. Use our conversation and repository findings so far, resolve any outstanding questions with me, and finish generating the implementation plan using the required framework. Do not implement it.',
                  { permission: 'restricted', attachments: [] }
                )
              }
            />
          )}
        {implementation && conversation && (
          <ImplementationActions
            modelBlocked={modelBlocked}
            conversation={conversation}
            onOpenDiff={(diff) => {
              panelVersion.current++
              showSupportingPanel({
                title: 'Worktree changes',
                content: <DiffPreview key={panelVersion.current} diff={diff} />
              })
            }}
          />
        )}
        {review && conversation && workItem && (
          <ReviewActions
            conversation={conversation}
            workItem={workItem}
            active={active || Boolean(reviewStarting)}
          />
        )}
        {!active && resultActions}
        {conversation?.workItemId && !review && needsMethodRestart && (
          <Group justify="center" className="py-2">
            <Button
              disabled={
                active ||
                estimatePending ||
                !workItem ||
                getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !==
                  (implementation ? 'implementing' : 'planning')
              }
              variant="subtle"
              size="xs"
              radius="xl"
              className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary"
              leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
              onClick={() => void restartMethod()}
            >
              Restart with current skills
            </Button>
          </Group>
        )}
        {conversation?.sourceIdeaId && (
          <Text size="sm">
            Generation method history is read-only. Continue the original Idea Conversation.
          </Text>
        )}
        <ConversationComposer
          implementation={governed}
          review={review}
          active={active || estimatePending || Boolean(reviewStarting)}
          advisory={advisory}
          blocked={modelBlocked || planningBlocked}
          defaultPermission={
            run?.profile.accessScope === 'workspace-write'
              ? run.profile.interactionMode === 'supervised'
                ? 'alwaysAsk'
                : 'allowAll'
              : 'restricted'
          }
          disabled={disabled || !!conversation?.sourceIdeaId || (!project && !advisory)}
          conversationId={conversation?.id ?? conversationId ?? undefined}
          projectId={project?.id}
          workItemId={conversation?.workItemId ?? null}
          target={target}
          targets={targets}
          onTarget={selectTarget}
          onSend={send}
          onStop={stop}
          onPreviewAttachment={(attachment) => {
            panelVersion.current++
            showSupportingPanel({
              title: attachment.name,
              content: <AttachmentPreview attachment={attachment} />
            })
          }}
        />
      </section>
    </main>
  )
}
