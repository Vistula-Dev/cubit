import { Button, Group, Select, Stack, Text, TextInput } from '@mantine/core'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { ClickUpReply } from '../../../../shared/integrations/clickup/contracts'
import { clickUpPriorities } from '../../../../shared/integrations/clickup/metadata'
import {
  buttonClass,
  inputClasses,
  secondaryClass,
  type ClickUpSnapshot,
  useClickUp
} from './useClickUp'

type TaskItem = ClickUpSnapshot['items'][number]
type Controls = ReturnType<typeof useClickUp>

function MetadataInputs({
  priority,
  setPriority,
  assignees,
  assigneesRef
}: {
  priority: string | null
  setPriority: (value: string | null) => void
  assignees: string
  assigneesRef: RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  return (
    <>
      <Select
        label="ClickUp priority"
        classNames={inputClasses}
        value={priority}
        onChange={setPriority}
        data={[
          { value: '', label: 'None' },
          ...clickUpPriorities.map((label, index) => ({ value: String(index + 1), label }))
        ]}
      />
      <TextInput
        label="ClickUp assignee IDs"
        description="Comma-separated ClickUp user IDs; leave empty to unassign."
        classNames={inputClasses}
        defaultValue={assignees}
        ref={assigneesRef}
      />
    </>
  )
}

async function saveMetadata(
  item: TaskItem,
  controls: Controls,
  priority: string | null,
  assignees: string
): Promise<ClickUpReply> {
  const ids = assignees.trim() ? assignees.split(',').map((value) => Number(value.trim())) : []
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
    return { ok: false, error: 'Enter valid positive ClickUp user IDs.' }
  const baseline = {
    name: item.name,
    description: item.description,
    status: item.task.status,
    priority: item.task.priority,
    assigneeIds: item.task.assignees.map((user) => user.id)
  }
  const reply = await controls.run({
    action: 'edit',
    workItemId: item.id,
    association: { taskId: item.task.id, accountId: item.task.accountId, listId: item.task.listId },
    baseline,
    name: item.name,
    description: item.description,
    priority: priority ? Number(priority) : null,
    assigneeIds: [...new Set(ids)]
  })
  return reply
}

function MetadataEdit({
  item,
  controls
}: {
  item: TaskItem
  controls: Controls
}): React.JSX.Element {
  const [baselineItem, setBaselineItem] = useState(item)
  const [priority, setPriority] = useState<string | null>(
    item.task.priority
      ? String(
          clickUpPriorities.indexOf(item.task.priority as (typeof clickUpPriorities)[number]) + 1
        )
      : ''
  )
  const assigneesRef = useRef<HTMLInputElement>(null)
  const assignees = baselineItem.task.assignees.map((user) => user.id).join(', ')
  const [error, setError] = useState('')
  return (
    <Stack gap="xs">
      <MetadataInputs {...{ priority, setPriority, assignees, assigneesRef }} />
      <Button
        className={buttonClass}
        disabled={controls.busy || Boolean(item.task.pendingEdit)}
        onClick={() =>
          void saveMetadata(
            baselineItem,
            controls,
            priority,
            assigneesRef.current?.value ?? ''
          ).then((reply) => {
            if (reply.ok) {
              setBaselineItem(reply.items.find((current) => current.id === item.id) ?? baselineItem)
              setError('')
            } else setError(reply.error)
          })
        }
      >
        Save metadata
      </Button>
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}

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
            value: command.priority ? clickUpPriorities[command.priority - 1] : 'none'
          }
        ]
      : []),
    ...(command.assigneeIds !== undefined
      ? [{ label: 'Assignees', value: command.assigneeIds.join(', ') || 'nobody' }]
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
  controls: Controls
}): React.JSX.Element | null {
  const pending = item.task.pendingEdit
  if (!pending) return null
  return (
    <Stack gap="xs" aria-label="Pending ClickUp edit">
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
        For conflicts, discard the command, refresh, and review a new edit. ClickUp does not provide
        an atomic edit precondition; a race can still occur between reads and writes.
      </Text>
    </Stack>
  )
}

function ScopeProposal({
  item,
  acceptedDescription
}: {
  item: TaskItem
  acceptedDescription: string
}): React.JSX.Element {
  const proposal = item.task.pendingScope
  return (
    <Stack gap="xs" aria-label="Accepted Cubit scope">
      <Text fw={600}>Accepted Cubit scope</Text>
      <Text
        component="pre"
        size="sm"
        className="whitespace-pre-wrap break-words max-h-48 overflow-auto"
      >
        {acceptedDescription}
      </Text>
      {proposal && (
        <>
          <Text role="status">
            ClickUp description changed. Pending proposal against revision{' '}
            {proposal.acceptedRevisionId ?? 'local scope'}; detected{' '}
            {new Date(proposal.detectedAt).toLocaleString()}. It has not been adopted for execution.
          </Text>
          <Text
            component="pre"
            size="sm"
            className="whitespace-pre-wrap break-words max-h-48 overflow-auto"
          >
            {proposal.content}
          </Text>
        </>
      )}
    </Stack>
  )
}

function UnlinkTask({ item, controls }: { item: TaskItem; controls: Controls }): React.JSX.Element {
  const [unlinking, setUnlinking] = useState(false)
  return unlinking ? (
    <Group>
      <Text size="sm">Preserve local work and disconnect this task?</Text>
      <Button
        className={buttonClass}
        disabled={controls.busy}
        onClick={() => void controls.run({ action: 'unlink', workItemId: item.id })}
      >
        Confirm unlink
      </Button>
      <Button className={secondaryClass} onClick={() => setUnlinking(false)}>
        Cancel
      </Button>
    </Group>
  ) : (
    <Button className={secondaryClass} disabled={controls.busy} onClick={() => setUnlinking(true)}>
      Unlink ClickUp task
    </Button>
  )
}

function TaskFreshness({
  item,
  connected
}: {
  item: TaskItem
  connected: boolean
}): React.JSX.Element {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const stale = now - Date.parse(item.task.syncedAt) > 5 * 60_000
  return (
    <Text role="status">
      ClickUp metadata:{' '}
      {!connected
        ? 'disconnected'
        : (item.task.pendingEdit?.state ??
          (item.task.availability === 'unavailable' ? 'failed' : stale ? 'stale' : 'current'))}
      . Last successful refresh: {new Date(item.task.syncedAt).toLocaleString()}.
    </Text>
  )
}

export function ClickUpPendingChanges({
  item,
  controls,
  acceptedDescription
}: {
  item: TaskItem
  controls: Controls
  acceptedDescription: string
}): React.JSX.Element {
  const connected =
    controls.snapshot?.account?.id === item.task.accountId &&
    controls.snapshot.projects.some(
      (project) =>
        project.id === item.projectId &&
        project.binding?.accountId === item.task.accountId &&
        project.binding.lists.some((list) => list.id === item.task.listId)
    )
  return (
    <Stack gap="sm">
      <TaskFreshness item={item} connected={Boolean(connected)} />
      <PendingEdit item={item} controls={controls} />
      <MetadataEdit
        key={`${item.task.id}:${item.task.accountId}:${item.task.listId}`}
        item={item}
        controls={controls}
      />
      <ScopeProposal item={item} acceptedDescription={acceptedDescription} />
      <UnlinkTask item={item} controls={controls} />
    </Stack>
  )
}
