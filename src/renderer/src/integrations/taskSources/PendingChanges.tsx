import { useTaskSource } from './TaskSourceContext'
import { Button, Divider, Group, Stack, Text } from '@mantine/core'
import { InfoIcon } from '@phosphor-icons/react'
import { AssistantMarkdown } from '../../components/AssistantMarkdown'
import { CollapsibleCard } from '../../components/CollapsibleCard'
import { useEffect, useState } from 'react'
import { taskPriorities } from '../../../../shared/integrations/taskSources/metadata'
import { taskDate } from '../../../../shared/integrations/taskSources/date'
import { ClickUpScopeActions } from '../clickup/ClickUpScopeActions'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceControls } from './useTaskSourceControls'

type TaskItem = TaskSourceSnapshot['items'][number]
function PendingEditPreview({
  pending
}: {
  pending: NonNullable<TaskItem['task']['pendingEdit']>
}): React.JSX.Element {
  const command = pending.command
  const fields = [
    ...(command.name !== command.baseline.name ? [{ label: 'Title', value: command.name }] : []),
    ...(command.description !== command.baseline.description
      ? [{ label: 'Description', value: command.description }]
      : []),
    ...(command.status !== undefined && command.status !== command.baseline.status
      ? [{ label: 'Business status', value: command.status }]
      : []),
    ...(command.priority !== undefined
      ? [
          {
            label: 'Priority',
            value: command.priority ? taskPriorities[command.priority - 1] : 'none'
          }
        ]
      : []),
    ...(command.assigneeIds !== undefined
      ? [{ label: 'Assignees', value: command.assigneeIds.join(', ') || 'nobody' }]
      : []),
    ...(command.labels !== undefined
      ? [{ label: 'Labels', value: command.labels.join(', ') || 'none' }]
      : []),
    ...(command.dueDate !== undefined
      ? [{ label: 'Due date', value: taskDate(command.dueDate) || 'none' }]
      : [])
  ]
  return (
    <Stack gap="xs">
      {fields.map((field) => (
        <Text key={field.label} size="sm" className="whitespace-pre-wrap break-words">
          {field.label}: {field.value}
        </Text>
      ))}
    </Stack>
  )
}

function PendingEdit({
  item,
  controls
}: {
  item: TaskItem
  controls: TaskSourceControls
}): React.JSX.Element | null {
  const { label } = useTaskSource()
  const pending = item.task.pendingEdit
  if (!pending) return null
  return (
    <Stack gap="xs" aria-label={`Pending ${label} edit`}>
      <Text role="status">
        Approved edit: {pending.state}. Queued {new Date(pending.createdAt).toLocaleString()}.{' '}
        {pending.error}
      </Text>
      <PendingEditPreview pending={pending} />
      <Group>
        <Button
          className={buttonClass}
          disabled={controls.busy || pending.state === 'conflict'}
          onClick={() => void controls.run({ action: 'retryEdit', workItemId: item.id })}
        >
          Retry approved edit
        </Button>
        <Button
          className={secondaryClass}
          disabled={controls.busy}
          onClick={() => void controls.run({ action: 'discardEdit', workItemId: item.id })}
        >
          Discard approved edit
        </Button>
      </Group>
      <Text size="xs">
        For conflicts, discard the command, refresh, and review a new edit. The tracker does not
        provide an atomic edit precondition; a race can still occur between reads and writes.
      </Text>
    </Stack>
  )
}

function DescriptionVersion({
  label,
  description
}: {
  label: string
  description: string
}): React.JSX.Element {
  return (
    <Stack component="section" aria-label={label} gap="xs">
      <Text size="sm" fw={600}>
        {label}
      </Text>
      <div className="max-h-48 overflow-auto rounded bg-background-secondary p-3 text-sm break-words">
        <AssistantMarkdown content={description || 'No description.'} />
      </div>
    </Stack>
  )
}

function ScopeChangeNotice({
  proposal
}: {
  proposal: NonNullable<TaskItem['task']['pendingScope']>
}): React.JSX.Element {
  const { label } = useTaskSource()
  return (
    <Group
      role="status"
      align="start"
      wrap="nowrap"
      gap="xs"
      className="rounded border-l-2 border-foreground-secondary bg-background-secondary p-3 !text-foreground-secondary"
    >
      <InfoIcon size={18} aria-hidden className="shrink-0 mt-0.5" />
      <Stack gap={4}>
        <Text size="sm" fw={600}>
          {label} description changed
        </Text>
        <Text size="xs">
          Detected {new Date(proposal.detectedAt).toLocaleString()} · Revision{' '}
          {proposal.acceptedRevisionId ?? 'local scope'}
        </Text>
        <Text size="sm">It has not been adopted for execution.</Text>
      </Stack>
    </Group>
  )
}

function ScopeProposal({
  item,
  controls,
  acceptedDescription,
  fromIdea
}: {
  item: TaskItem
  controls: TaskSourceControls
  acceptedDescription: string
  fromIdea: boolean
}): React.JSX.Element {
  const { label, vendor } = useTaskSource()
  const proposal = item.task.pendingScope
  return (
    <CollapsibleCard title="Cubit description">
      <DescriptionVersion label="Retained Cubit description" description={acceptedDescription} />
      {proposal && (
        <>
          <Divider className="!border-foreground-secondary/20" />
          <ScopeChangeNotice proposal={proposal} />
          <DescriptionVersion
            label={`Changed ${label} description · not adopted`}
            description={proposal.content}
          />
          {vendor === 'clickup' && (
            <ClickUpScopeActions
              item={item}
              proposal={proposal}
              fromIdea={fromIdea}
              controls={controls}
            />
          )}
        </>
      )}
    </CollapsibleCard>
  )
}

export function TaskFreshness({
  item,
  controls
}: {
  item: TaskItem
  controls: TaskSourceControls
}): React.JSX.Element {
  const { label } = useTaskSource()
  const connected =
    controls.snapshot?.account?.id === item.task.accountId &&
    controls.snapshot.projects.some(
      (project) =>
        project.id === item.projectId &&
        project.binding?.accountId === item.task.accountId &&
        project.binding.lists.some((list) => list.id === item.task.listId)
    )
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const stale = now - Date.parse(item.task.syncedAt) > 5 * 60_000
  return (
    <Text role="status" size="xs" className="!text-foreground-secondary">
      {label}:{' '}
      {!connected
        ? 'disconnected'
        : (item.task.pendingEdit?.state ??
          (item.task.availability === 'unavailable' ? 'failed' : stale ? 'stale' : 'current'))}
      {' · Last refreshed: '}
      {new Date(item.task.syncedAt).toLocaleString()}
    </Text>
  )
}

export function PendingChanges({
  item,
  controls,
  acceptedDescription,
  fromIdea
}: {
  item: TaskItem
  controls: TaskSourceControls
  acceptedDescription: string
  fromIdea: boolean
}): React.JSX.Element {
  return (
    <Stack gap="sm">
      <PendingEdit item={item} controls={controls} />
      <ScopeProposal
        item={item}
        controls={controls}
        acceptedDescription={acceptedDescription}
        fromIdea={fromIdea}
      />
    </Stack>
  )
}
