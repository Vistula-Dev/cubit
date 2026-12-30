import { useTaskSource } from './taskSourceContext'
import { Divider, Group, Stack, Text } from '@mantine/core'
import { InfoIcon } from '@phosphor-icons/react'
import { AssistantMarkdown } from '../../components/AssistantMarkdown'
import { CollapsibleCard } from '../../components/CollapsibleCard'
import { useEffect, useState, type ReactNode } from 'react'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceControls } from './useTaskSourceControls'

type TaskItem = TaskSourceSnapshot['items'][number]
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
      <div className="max-h-48 overflow-auto rounded surface-secondary p-3 text-sm break-words">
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

export function PendingChanges({
  item,
  acceptedDescription,
  actions
}: {
  item: TaskItem
  acceptedDescription: string
  actions: ReactNode
}): React.JSX.Element {
  const { label } = useTaskSource()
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
          {actions}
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
