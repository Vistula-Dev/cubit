import { IconButton } from '../IconButton'
import { ActionIcon, Anchor, Button, Group, Loader, Stack, Text } from '@mantine/core'
import { BookmarkSimpleIcon, CopyIcon, PaperclipIcon } from '@phosphor-icons/react'
import { memo, useEffect, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationTurn,
  type PermissionDecision
} from '../../../../shared/conversations'
import { getPlanningMessage } from '../../../../shared/workItems/planning'
import { getReviewMessage } from '../../../../shared/workItems/review'
import { splitGitDiffSections, summarizeGitDiff } from '../../utils/diffExpansion'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { useStreamingText } from '../../utils/useStreamingText'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { StreamingMarkdown } from '../StreamingMarkdown'
import { buttonClass } from '../controlClasses'
import { DiffCounts } from '../DiffCounts'
import { ConversationActivityTimeline } from './ConversationActivityTimeline'
import { ConversationMethod } from './ConversationMethod'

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

function CompletedTurnActivity({
  activities,
  elapsedLabel,
  onPermission
}: {
  activities: ConversationTurn['activities']
  elapsedLabel: string
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  return (
    <details
      className="my-2 text-sm text-foreground-secondary"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="cursor-pointer">Worked for {elapsedLabel}</summary>
      {expanded &&
        (activities.length > 0 ? (
          <ConversationActivityTimeline activities={activities} onPermission={onPermission} />
        ) : (
          <Text size="sm">No activity</Text>
        ))}
    </details>
  )
}

function TurnActivity({
  turn,
  active,
  startedAt,
  onPermission
}: {
  turn: ConversationTurn
  active: boolean
  startedAt: string
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
}): React.JSX.Element {
  const activities = turn.activities
    .filter(({ type }) => type !== 'reasoning')
    .map((activity) =>
      activity.type === 'command' || activity.type === 'tool'
        ? { ...activity, detail: '' }
        : activity
    )
  if (!active) {
    const { label } = formatElapsed(startedAt, Date.parse(turn.updatedAt))
    return (
      <CompletedTurnActivity
        activities={activities}
        elapsedLabel={label}
        onPermission={onPermission}
      />
    )
  }
  const status =
    turn.activities.findLast(({ status }) => status === 'inProgress')?.title ?? 'Thinking...'
  return (
    <>
      <TurnTimer startedAt={startedAt} starting={turn.status === 'starting'} />
      {turn.status !== 'starting' && (
        <Text className="animate-pulse text-foreground-secondary" size="sm">
          {status}
        </Text>
      )}
      <ConversationActivityTimeline
        allowForRun={Boolean(turn.runId)}
        activities={activities.filter(({ status }) => status === 'pending')}
        onPermission={onPermission}
      />
    </>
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
  if (!assistantText)
    return active ? null : <Text>{turn.status === 'failed' ? 'Turn failed.' : 'No response.'}</Text>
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
  sourceMessageId
}: {
  sourceMessageId?: string
  onSaveFinding?: (turn: ConversationTurn) => void
  onPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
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
}): React.JSX.Element {
  const active = isConversationTurnActive(turn)
  const sourceRole = turn.messages.find((message) => message.id === sourceMessageId)?.role
  const startedAt = (turn.status === 'starting' && sentAt) || turn.createdAt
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
      <div
        className={`group rounded-sm ${sourceRole === 'assistant' ? 'ring-1 ring-foreground-secondary' : ''}`}
        data-source-message={sourceRole === 'assistant' ? sourceMessageId : undefined}
      >
        <ConversationMethod method={turn.method} />
        <TurnActivity
          active={active}
          startedAt={startedAt}
          onPermission={onPermission}
          turn={turn}
        />
        <TurnResponse
          onSaveFinding={onSaveFinding}
          turn={turn}
          purpose={purpose}
          hasWorkItem={hasWorkItem}
          conversationId={conversationId}
          streamRevision={streamRevision}
          onOpenDiff={onOpenDiff}
        />
      </div>
    </Stack>
  )
})
