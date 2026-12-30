import { IconButton } from '../IconButton'
import { ActionIcon, Anchor, Button, Group, Loader, Stack, Text } from '@mantine/core'
import { BookmarkSimpleIcon, CopyIcon, PaperclipIcon } from '@phosphor-icons/react'
import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationTurn,
  type PermissionDecision
} from '../../../../shared/conversations'
import type { ContextChip as ContextChipData } from '../../../../shared/contextChips'
import { getPlanningMessage } from '../../../../shared/workItems/planning'
import { getReviewMessage } from '../../../../shared/workItems/review'
import { splitGitDiffSections, summarizeGitDiff } from '../../utils/diffExpansion'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { useStreamingText } from '../../utils/useStreamingText'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { StreamingMarkdown } from '../StreamingMarkdown'
import { buttonClass } from '../controlClasses'
import { DiffCounts } from '../DiffCounts'
import { ChangedDuringResearch } from '../ideas/ResearchBaseline'
import { usePlaceRequest } from '../navigation/placeContext'
import { usePlaceTarget } from '../navigation/usePlaceTarget'
import {
  ContextChipIcon,
  ContextChipModal,
  ContextChipSourceLink
} from '../richTextEditor/ContextChip'
import { hasContextSourceLink } from './contextSourceNavigation'
import { ConversationActivityTimeline, type ActivityOwner } from './ConversationActivityTimeline'
import { ConversationMethod } from './ConversationMethod'
import { TurnEnding, TurnEndingLabel } from './TurnEnding'

function SentContextChip({ chip }: { chip: ContextChipData }): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const navigable = hasContextSourceLink(chip)
  return (
    <span
      data-sent-context-chip={chip.id}
      className="inline-flex max-w-full items-center gap-1 rounded border border-foreground-secondary/30 bg-background-secondary px-2 py-0.5 text-xs text-foreground"
    >
      <button
        type="button"
        title={chip.source.title}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1 bg-transparent p-0 text-xs text-foreground hover:underline"
        onClick={() => setOpened(true)}
      >
        <ContextChipIcon kind={chip.kind} />
        <span className="truncate">{chip.label}</span>
      </button>
      {navigable && <ContextChipSourceLink chip={chip} compact />}
      <ContextChipModal chip={chip} opened={opened} onClose={() => setOpened(false)} />
    </span>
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
        <IconButton label="Save finding" icon={<BookmarkSimpleIcon />} onClick={onSaveFinding} />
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
  const files = splitGitDiffSections(diff)
    .filter(({ section }) => section.startsWith('diff --git '))
    .map(({ name, section }) => ({ name, ...summarizeGitDiff(section) }))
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
        <Button className={buttonClass} onClick={() => onOpen(diff)} size="xs">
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

const slowStartSeconds = 10

function StartingStatus({
  elapsed,
  elapsedLabel
}: {
  elapsed: number
  elapsedLabel: string
}): React.JSX.Element {
  const slow = elapsed >= slowStartSeconds
  return (
    <Group gap="xs" wrap="nowrap">
      <Loader size="xs" color="var(--color-foreground-secondary)" aria-hidden />
      <Text className="!text-foreground-secondary" size="sm">
        {slow ? 'Still starting. This can take a while.' : 'Starting agent...'}
      </Text>
      {slow && (
        // Hidden so that the live region does not announce every second.
        <Text aria-hidden className="!text-foreground-secondary tabular-nums" size="sm">
          {elapsedLabel}
        </Text>
      )}
    </Group>
  )
}

function formatElapsed(startedAt: string, endedAt: number): { elapsed: number; label: string } {
  const elapsed = Math.max(0, Math.floor((endedAt - Date.parse(startedAt)) / 1000))
  return { elapsed, label: `${Math.floor(elapsed / 60)}min ${elapsed % 60}s` }
}

function TurnTimer({
  startedAt,
  starting
}: {
  startedAt: string
  starting: boolean
}): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const { elapsed, label } = formatElapsed(startedAt, now)
  if (starting) return <StartingStatus elapsed={elapsed} elapsedLabel={label} />
  return (
    <Group gap="xs" wrap="nowrap">
      <Loader size="xs" color="var(--color-foreground-secondary)" aria-hidden />
      <Text className="!text-foreground-secondary tabular-nums" size="sm">
        Working for {label}
      </Text>
    </Group>
  )
}

/** The activity of the Turn that a place is opening. */
function useRequestedActivity({ conversationId, turnId }: ActivityOwner): string | undefined {
  const place = usePlaceRequest(
    (place) =>
      (place.kind === 'activity' || place.kind === 'request') &&
      place.conversationId === conversationId &&
      place.turnId === turnId
  )?.place
  return place && 'activityId' in place ? place.activityId : undefined
}

function CompletedTurnActivity({
  turn,
  activities,
  owner,
  requestedId,
  elapsedLabel,
  onPermission,
  onOpenDiff
}: {
  turn: ConversationTurn
  owner?: ActivityOwner
  requestedId?: string
  activities: ConversationTurn['activities']
  elapsedLabel: string
  onPermission?: (activityId: string, decision: PermissionDecision) => Promise<void>
  onOpenDiff: (diff: string, file?: string) => void
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)
  const requested = activities.some(({ id }) => id === requestedId)
  // The activities are drawn only while the section is open.
  useEffect(() => {
    if (requested && details.current) details.current.open = true
  }, [requested])
  return (
    <details
      ref={details}
      className="my-2 text-sm text-foreground-secondary"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="cursor-pointer">
        <TurnEndingLabel turn={turn} elapsedLabel={elapsedLabel} />
      </summary>
      {expanded &&
        (activities.length > 0 ? (
          <ConversationActivityTimeline
            activities={activities}
            owner={owner}
            onOpenDiff={onOpenDiff}
            onPermission={onPermission}
          />
        ) : (
          <Text size="sm">No activity</Text>
        ))}
    </details>
  )
}

function TurnActivity({
  turn,
  conversationId,
  active,
  startedAt,
  onPermission,
  onOpenDiff,
  readOnly = false
}: {
  turn: ConversationTurn
  conversationId: string
  active: boolean
  startedAt: string
  onPermission?: (activityId: string, decision: PermissionDecision) => Promise<void>
  onOpenDiff: (diff: string, file?: string) => void
  readOnly?: boolean
}): React.JSX.Element {
  const activities = turn.activities
    .filter(({ type }) => type !== 'reasoning')
    .map((activity) =>
      activity.type === 'command' || activity.type === 'tool'
        ? { ...activity, detail: '' }
        : activity
    )
  const owner = { conversationId, turnId: turn.id }
  const requestedId = useRequestedActivity(owner)
  const shown = active ? activities.filter(({ status }) => status === 'pending') : activities
  // Reasoning and the finished steps of a working Turn are not drawn, so the whole section stands
  // in for them.
  const hiddenId = shown.some(({ id }) => id === requestedId) ? undefined : requestedId
  const section = usePlaceTarget<HTMLDivElement>({
    kind: 'activity',
    ...owner,
    activityId: readOnly ? '' : (hiddenId ?? '')
  })
  if (!active) {
    const { label } = formatElapsed(startedAt, Date.parse(turn.updatedAt))
    return (
      <div ref={section}>
        <CompletedTurnActivity
          turn={turn}
          activities={shown}
          owner={readOnly ? undefined : owner}
          requestedId={readOnly ? undefined : requestedId}
          elapsedLabel={label}
          onOpenDiff={onOpenDiff}
          onPermission={readOnly ? undefined : onPermission}
        />
      </div>
    )
  }
  const status =
    turn.activities.findLast(({ status }) => status === 'inProgress')?.title ?? 'Thinking...'
  return (
    <div ref={section}>
      <TurnTimer startedAt={startedAt} starting={turn.status === 'starting'} />
      {turn.status !== 'starting' && (
        <Text className="animate-pulse text-foreground-secondary" size="sm">
          {status}
        </Text>
      )}
      <ConversationActivityTimeline
        allowForRun={Boolean(turn.runId)}
        activities={shown}
        owner={owner}
        onOpenDiff={onOpenDiff}
        onPermission={onPermission}
      />
    </div>
  )
}

function TurnAssistantContent({
  assistantText,
  active,
  turn
}: {
  assistantText: string
  active: boolean
  turn: ConversationTurn
}): React.JSX.Element | null {
  if (!assistantText) {
    if (turn.status === 'failed') return <Text>Turn failed.</Text>
    return turn.status === 'completed' ? <Text>No response.</Text> : null
  }
  return active ? (
    <StreamingMarkdown content={assistantText} citations={turn.citations} />
  ) : (
    <AssistantMarkdown
      className="chat-content"
      content={assistantText}
      citations={turn.citations}
    />
  )
}

function TurnResponse({
  turn,
  purpose,
  hasWorkItem,
  conversationId,
  streamRevision,
  onOpenDiff,
  onSaveFinding
}: {
  onSaveFinding?: (turn: ConversationTurn) => void
  turn: ConversationTurn
  purpose?: Conversation['purpose']
  hasWorkItem: boolean
  conversationId: string
  streamRevision: number
  onOpenDiff: (diff: string, file?: string) => void
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const streamedText = useStreamingText(conversationId, turn, streamRevision)
  const planning = hasWorkItem && !turn.runId
  const assistantText = planning
    ? getPlanningMessage({ ...turn, assistantText: streamedText })
    : purpose === 'review'
      ? getReviewMessage(streamedText)
      : streamedText
  return (
    <>
      <TurnAssistantContent active={active} assistantText={assistantText} turn={turn} />
      {!active && <TurnEnding turn={turn} />}
      {!active && turn.diff && <TurnDiff diff={turn.diff} onOpen={onOpenDiff} />}
      <ChangedDuringResearch baseline={turn.researchBaseline} />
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

/** Connects the prompt or the response, each drawn for every message of its role in the Turn. */
function useMessageTarget(
  conversationId: string,
  turn: ConversationTurn,
  role: 'user' | 'assistant',
  enabled = true
): RefObject<HTMLDivElement | null> {
  const place = usePlaceRequest(
    (place) =>
      enabled &&
      place.kind === 'message' &&
      place.conversationId === conversationId &&
      place.turnId === turn.id &&
      turn.messages.some((message) => message.id === place.messageId && message.role === role)
  )?.place
  return usePlaceTarget({
    kind: 'message',
    conversationId,
    turnId: turn.id,
    messageId: enabled && place?.kind === 'message' ? place.messageId : ''
  })
}

/** One prompt with the activity and response that followed it. */
export const TurnView = memo(function TurnView({
  onPermission,
  onOpenDiff,
  onOpenAttachment,
  sentAt,
  turn,
  purpose,
  hasWorkItem,
  conversationId,
  streamRevision,
  onSaveFinding,
  readOnly = false
}: {
  onSaveFinding?: (turn: ConversationTurn) => void
  onPermission?: (activityId: string, decision: PermissionDecision) => Promise<void>
  onOpenDiff: (diff: string, file?: string) => void
  /** Missing until the attachments are saved with the Turn. */
  onOpenAttachment?: (turnId: string, index: number, name: string) => void
  /** When the user sent the message, which is before the Turn was created. */
  sentAt?: string
  turn: ConversationTurn
  conversationId: string
  streamRevision: number
  purpose?: Conversation['purpose']
  hasWorkItem: boolean
  readOnly?: boolean
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const prompt = useMessageTarget(conversationId, turn, 'user', !readOnly)
  const response = useMessageTarget(conversationId, turn, 'assistant', !readOnly)
  const userMessage = turn.messages.find(({ role }) => role === 'user')
  const contextChips = userMessage?.context ?? []
  const startedAt = (turn.status === 'starting' && sentAt) || turn.createdAt
  return (
    <Stack gap="md">
      <div className="group ml-auto max-w-[85%]">
        <div ref={prompt} className="rounded-xl surface-secondary px-4 py-3 text-left">
          <TurnPrompt turn={turn} />
        </div>
        {contextChips.length > 0 && (
          <Group gap="xs" justify="flex-end" mt="xs">
            {contextChips.map((chip) => (
              <SentContextChip key={chip.id} chip={chip} />
            ))}
          </Group>
        )}
        {turn.attachmentNames.length > 0 && (
          <Group gap="xs" justify="flex-end" mt="xs">
            {turn.attachmentNames.map((name, index) => (
              <Anchor
                key={`${index}-${name}`}
                className="!max-w-full !text-foreground-secondary hover:!text-foreground"
                component="button"
                disabled={!onOpenAttachment}
                onClick={() => onOpenAttachment?.(turn.id, index, name)}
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
      <div className="group rounded-sm" ref={response}>
        <ConversationMethod method={turn.method} />
        <TurnActivity
          active={active}
          startedAt={startedAt}
          onOpenDiff={onOpenDiff}
          onPermission={readOnly ? undefined : onPermission}
          readOnly={readOnly}
          turn={turn}
          conversationId={conversationId}
        />
        <TurnResponse
          onSaveFinding={readOnly ? undefined : onSaveFinding}
          turn={turn}
          purpose={purpose}
          hasWorkItem={hasWorkItem}
          conversationId={conversationId}
          streamRevision={readOnly ? 0 : streamRevision}
          onOpenDiff={onOpenDiff}
        />
      </div>
    </Stack>
  )
})
