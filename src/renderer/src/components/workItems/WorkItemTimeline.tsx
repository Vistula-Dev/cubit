import { Anchor, Button, Select, Stack, Text, Title } from '@mantine/core'
import { CaretRightIcon } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import {
  taskSourceNames,
  type TaskSourceVendor
} from '../../../../shared/integrations/taskSources/externalTask.ts'
import {
  getTimelineEntryLevel,
  timelineEntryLevels,
  workItemTimelineEntryCatalog,
  type TaskProgressUpdateEntry,
  type TaskPullRequestCommentEntry,
  type TaskUpdateAutoRetry,
  type TaskUpdateReference,
  type TimelineEntryLevel,
  type WorkItemTimelineEntry
} from '../../../../shared/workItems/workItemTimeline.ts'
import { taskSourceAPI } from '../../integrations/taskSources/useTaskSourceControls'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { secondaryClass } from '../controlClasses'

const stationColors: Record<TimelineEntryLevel, string> = {
  debug: 'color-mix(in srgb, var(--color-foreground-secondary) 55%, var(--color-background))',
  info: 'var(--color-foreground)',
  warning: 'var(--color-proposal-3)',
  error: 'var(--color-danger)',
  decision: 'var(--color-proposal-1)',
  fate: 'var(--color-proposal-2)'
}

function RetryTaskUpdateAction({
  workItemId,
  entryId,
  service
}: {
  workItemId: string
  entryId: string
  service: TaskSourceVendor
}): React.JSX.Element {
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const retry = (): void => {
    setRetrying(true)
    setError(null)
    void taskSourceAPI(service)
      .request({ action: 'retryUpdate', workItemId, entryId })
      .then((reply) => {
        if (!reply.ok) setError(reply.error)
      })
      .catch(() => {
        setError(unavailableMessage)
      })
      .finally(() => {
        setRetrying(false)
      })
  }
  return (
    <Stack gap={4} className="items-start">
      <Button size="xs" className={secondaryClass} disabled={retrying} onClick={retry}>
        Try again
      </Button>
      {error && (
        <Text size="xs" role="alert" className="!text-danger">
          {error}
        </Text>
      )}
    </Stack>
  )
}

function NextRetryTime({
  retryAt,
  autoRetry
}: {
  retryAt: string
  autoRetry?: TaskUpdateAutoRetry
}): React.JSX.Element {
  return (
    <Text size="xs" className="!text-foreground-secondary">
      Next possible time: <time dateTime={retryAt}>{new Date(retryAt).toLocaleTimeString()}</time>
      {autoRetry === 'scheduled' ? ' · Retrying automatically' : ''}
    </Text>
  )
}

function TaskUpdateSummary({
  entryId,
  service,
  task,
  headerSuffix,
  outcome,
  danger,
  retryAt,
  autoRetry,
  canRetry,
  workItemId,
  children
}: {
  entryId: string
  service: TaskSourceVendor
  task: TaskUpdateReference
  headerSuffix?: string
  outcome: string
  danger: boolean
  retryAt?: string | null
  autoRetry?: TaskUpdateAutoRetry
  canRetry: boolean
  workItemId?: string
  children?: ReactNode
}): React.JSX.Element {
  return (
    <Stack gap={4} mt={4} className="text-foreground">
      <Text size="xs" className="!text-foreground">
        {taskSourceNames[service].label} ·{' '}
        <Anchor
          href={task.url}
          target="_blank"
          rel="noreferrer"
          size="xs"
          className="!text-foreground underline"
        >
          {task.name}
        </Anchor>
        {headerSuffix ? ` · ${headerSuffix}` : null}
      </Text>
      <Text size="xs" className={danger ? '!text-danger' : '!text-foreground-secondary'}>
        {outcome}
      </Text>
      {children}
      {retryAt && <NextRetryTime retryAt={retryAt} autoRetry={autoRetry} />}
      {workItemId && canRetry && (
        <RetryTaskUpdateAction workItemId={workItemId} entryId={entryId} service={service} />
      )}
    </Stack>
  )
}

function TaskProgressSummary({
  entry,
  workItemId
}: {
  entry: TaskProgressUpdateEntry
  workItemId?: string
}): React.JSX.Element {
  const { payload } = entry
  const outcome =
    payload.result === 'sent'
      ? 'Sent'
      : payload.result === 'skipped'
        ? payload.reason
          ? `Skipped: ${payload.reason}`
          : 'Skipped'
        : payload.reason
          ? `Failed: ${payload.reason}`
          : 'Failed'
  return (
    <TaskUpdateSummary
      entryId={entry.id}
      service={payload.service}
      task={payload.task}
      headerSuffix={`${payload.previousValue ?? 'none'} → ${payload.nextValue}`}
      outcome={outcome}
      danger={payload.result === 'failed'}
      retryAt={payload.retryAt}
      autoRetry={payload.autoRetry}
      canRetry={payload.result === 'failed'}
      workItemId={workItemId}
    />
  )
}

function PullRequestCommentSummary({
  entry,
  workItemId
}: {
  entry: TaskPullRequestCommentEntry
  workItemId?: string
}): React.JSX.Element {
  const { payload } = entry
  const outcome =
    payload.result === 'posted'
      ? 'Posted'
      : payload.result === 'not_confirmed'
        ? 'Not confirmed'
        : payload.reason
          ? `Not posted: ${payload.reason}`
          : 'Not posted'
  return (
    <TaskUpdateSummary
      entryId={entry.id}
      service={payload.service}
      task={payload.task}
      outcome={outcome}
      danger={payload.result === 'not_posted'}
      retryAt={payload.retryAt}
      autoRetry={payload.autoRetry}
      canRetry={payload.result !== 'posted'}
      workItemId={workItemId}
    >
      <Anchor
        href={payload.pullRequestUrl}
        target="_blank"
        rel="noreferrer"
        size="xs"
        className="!text-foreground underline break-all"
      >
        {payload.pullRequestUrl}
      </Anchor>
    </TaskUpdateSummary>
  )
}

function TimelineEntryDetails({
  entry,
  label
}: {
  entry: WorkItemTimelineEntry
  label: string
}): React.JSX.Element {
  const [mounted, setMounted] = useState(false)
  return (
    <details
      className="group text-sm text-foreground-secondary"
      onToggle={(event) => {
        if (event.currentTarget.open) setMounted(true)
      }}
    >
      <summary
        className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"
        aria-label={`Event details for ${label}`}
      >
        <div className="flex items-center gap-2">
          <Text component="span" fw={600} className="!text-foreground">
            {label}
          </Text>
          <CaretRightIcon
            aria-hidden
            size={14}
            className="shrink-0 transition-transform group-open:rotate-90"
          />
        </div>
        <Text c="dimmed" size="xs">
          <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
        </Text>
      </summary>
      {mounted && (
        <>
          <Text size="sm" className="!text-foreground" mt="xs">
            {entry.description}
          </Text>
          {'payload' in entry && (
            <Text
              className="overflow-x-auto whitespace-pre-wrap break-words !text-foreground"
              component="pre"
              mt="xs"
              size="xs"
            >
              {JSON.stringify(entry.payload, null, 2)}
            </Text>
          )}
        </>
      )}
    </details>
  )
}

function TimelineEntry({
  entry,
  workItemId
}: {
  entry: WorkItemTimelineEntry
  workItemId?: string
}): React.JSX.Element {
  const type = workItemTimelineEntryCatalog[entry.type]
  const level = getTimelineEntryLevel(entry)
  return (
    <li className="relative min-w-0 pb-6 pl-7 last:pb-0 before:absolute before:-bottom-2 before:left-[4.5px] before:top-2 before:w-px before:bg-foreground-secondary/40 last:before:hidden">
      <span
        aria-hidden
        className="absolute left-0 top-[7px] size-2.5 rounded-full"
        style={{ backgroundColor: stationColors[level] }}
      />
      <TimelineEntryDetails entry={entry} label={type.label} />
      {entry.type === 'task_progress_updated' && (
        <TaskProgressSummary entry={entry} workItemId={workItemId} />
      )}
      {entry.type === 'task_pull_request_comment' && (
        <PullRequestCommentSummary entry={entry} workItemId={workItemId} />
      )}
    </li>
  )
}

function TimelineLevelSelect({
  minimumLevel,
  onChange
}: {
  minimumLevel: TimelineEntryLevel
  onChange: (level: TimelineEntryLevel) => void
}): React.JSX.Element {
  return (
    <Select
      label="Minimum event level"
      allowDeselect={false}
      data={timelineEntryLevels.map((value) => ({
        value,
        label: value[0].toUpperCase() + value.slice(1)
      }))}
      value={minimumLevel}
      onChange={(value) => {
        if (value) onChange(value as TimelineEntryLevel)
      }}
    />
  )
}

export function WorkItemTimeline({
  entries,
  workItemId
}: {
  entries: readonly WorkItemTimelineEntry[]
  workItemId?: string
}): React.JSX.Element {
  const [minimumLevel, setMinimumLevel] = useState<TimelineEntryLevel>('info')
  const visible = entries
    .filter(
      (entry) =>
        timelineEntryLevels.indexOf(getTimelineEntryLevel(entry)) <=
        timelineEntryLevels.indexOf(minimumLevel)
    )
    .toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))
  return (
    <Stack component="section" aria-label="Work item timeline" gap="md" className="min-w-0">
      <Title order={2}>Timeline</Title>
      <TimelineLevelSelect minimumLevel={minimumLevel} onChange={setMinimumLevel} />
      <ol className="m-0 list-none p-0">
        {visible.map((entry) => (
          <TimelineEntry entry={entry} workItemId={workItemId} key={entry.id} />
        ))}
      </ol>
      {!visible.length && (
        <Text c="dimmed" size="sm">
          No events at this level.
        </Text>
      )}
    </Stack>
  )
}
