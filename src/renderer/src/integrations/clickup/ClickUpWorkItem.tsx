import { ActionIcon, Group, Select, Text, Tooltip } from '@mantine/core'
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  UploadSimpleIcon,
  CalendarBlankIcon,
  FlagIcon,
  ListChecksIcon,
  UserIcon,
  WarningIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { mappedTaskStatus } from '../../../../shared/taskSources'
import { WorkItemContentFields } from '../../components/WorkItemContentFields'
import type { WorkItem } from '../../models/WorkItem'
import { ClickUpTaskNotice } from './ClickUpNotices'
import { clickUpLabel } from './clickUpLabels'
import { useClickUpWorkItemEditor, type ClickUpWorkItemEditor } from './useClickUpWorkItemEditor'
import { ClickUpPendingChanges } from './ClickUpPendingChanges'
import { secondaryClass, inputClasses, useClickUp, type ClickUpSnapshot } from './useClickUp'

type TaskItem = ClickUpSnapshot['items'][number]
type ClickUpControls = ReturnType<typeof useClickUp>

interface ClickUpControlAction {
  label: string
  icon: typeof ArrowClockwiseIcon
  disabled: boolean
  onClick: () => void
}

function ClickUpIconButton({
  label,
  children,
  onClick,
  href,
  disabled
}: {
  label: string
  children: ReactNode
  onClick?: () => void
  href?: string
  disabled?: boolean
}): React.JSX.Element {
  const icon = href ? (
    <ActionIcon
      component="a"
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className={secondaryClass}
    >
      {children}
    </ActionIcon>
  ) : (
    <ActionIcon aria-label={label} className={secondaryClass} disabled={disabled} onClick={onClick}>
      {children}
    </ActionIcon>
  )
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}>
      <span className="inline-flex">{icon}</span>
    </Tooltip>
  )
}

function clickUpControlActions(
  item: TaskItem,
  editor: ClickUpWorkItemEditor,
  busy: boolean,
  run: ClickUpControls['run']
): ClickUpControlAction[] {
  const disabled = busy || editor.uploading
  return [
    {
      label: 'Refresh ClickUp task',
      icon: ArrowClockwiseIcon,
      disabled,
      onClick: () => void run({ action: 'refresh', workItemId: item.id })
    },
    {
      label: 'Upload ClickUp changes',
      icon: UploadSimpleIcon,
      disabled: disabled || !editor.dirty,
      onClick: () => void editor.upload()
    },
    {
      label: 'Discard ClickUp changes',
      icon: ArrowCounterClockwiseIcon,
      disabled: disabled || !editor.dirty,
      onClick: editor.discard
    }
  ]
}

function ClickUpContentWarning(): React.JSX.Element {
  return (
    <Tooltip
      multiline
      w={320}
      label="ClickUp content changed. Discard your draft to load current content before uploading."
      classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
    >
      <span
        role="img"
        aria-label="ClickUp content changed"
        tabIndex={0}
        className="inline-flex text-kanban-planning"
      >
        <WarningIcon size={18} weight="fill" aria-hidden />
      </span>
    </Tooltip>
  )
}

function ClickUpContentControls({
  item,
  editor,
  busy,
  run
}: {
  item: TaskItem
  editor: ClickUpWorkItemEditor
  busy: boolean
  run: ClickUpControls['run']
}): React.JSX.Element {
  const actions = clickUpControlActions(item, editor, busy, run)
  return (
    <Group gap="xs" aria-label="ClickUp task controls">
      <ClickUpIconButton label="Open in ClickUp" href={item.task.url}>
        <ArrowSquareOutIcon size={18} />
      </ClickUpIconButton>
      {actions.map(({ icon: Icon, ...action }) => (
        <ClickUpIconButton key={action.label} {...action}>
          <Icon size={18} />
        </ClickUpIconButton>
      ))}
      {editor.changed && editor.dirty && <ClickUpContentWarning />}
      <Text size="xs" className="!text-foreground-secondary">
        Last refreshed: {new Date(item.task.syncedAt).toLocaleString()}
      </Text>
    </Group>
  )
}

function ClickUpFieldIcon({
  label,
  tooltip = label,
  icon: Icon
}: {
  label: string
  tooltip?: string
  icon: typeof UserIcon
}): React.JSX.Element {
  return (
    <Tooltip label={tooltip} classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}>
      <span
        role="img"
        aria-label={label}
        tabIndex={0}
        className="inline-flex shrink-0 !text-foreground-secondary"
      >
        <Icon size={18} aria-hidden />
      </span>
    </Tooltip>
  )
}

function ExternalStatus({
  item,
  snapshot,
  editor,
  busy,
  locked
}: {
  item: TaskItem
  snapshot: ClickUpSnapshot
  editor: ClickUpWorkItemEditor
  busy: boolean
  locked: boolean
}): React.JSX.Element {
  const statuses =
    snapshot.projects
      .find(({ id }) => id === item.projectId)
      ?.binding?.lists.find(({ id }) => id === item.task.listId)?.statuses ?? []
  return (
    <Group gap="xs" wrap="nowrap">
      <ClickUpFieldIcon
        label="ClickUp status"
        icon={ListChecksIcon}
        tooltip={
          locked
            ? 'ClickUp status is controlled by the mapping for the current Cubit stage.'
            : 'ClickUp status (separate from development stage)'
        }
      />
      <Select
        className="grow"
        classNames={inputClasses}
        aria-label="ClickUp status"
        allowDeselect={false}
        disabled={busy || locked}
        data={[...new Set([item.task.status, editor.status, ...statuses])].map((value) => ({
          value,
          label: clickUpLabel(value)
        }))}
        value={editor.status}
        onChange={(status) => {
          if (status) editor.setStatus(status)
        }}
      />
    </Group>
  )
}

function MetadataValue({
  label,
  icon,
  children
}: {
  label: string
  icon: typeof UserIcon
  children: ReactNode
}): React.JSX.Element {
  return (
    <Group gap={6} wrap="nowrap">
      <ClickUpFieldIcon label={label} icon={icon} />
      <Text size="sm">{children}</Text>
    </Group>
  )
}

function TaskMetadata({ item }: { item: TaskItem }): React.JSX.Element {
  return (
    <Group gap="sm" aria-label="ClickUp task metadata">
      <MetadataValue label="Assigned" icon={UserIcon}>
        {item.task.assignees.map(({ name }) => name).join(', ') || 'Nobody'}
      </MetadataValue>
      <MetadataValue label="Priority" icon={FlagIcon}>
        {clickUpLabel(item.task.priority ?? 'None')}
      </MetadataValue>
      <MetadataValue label="Due date" icon={CalendarBlankIcon}>
        {item.task.dueDate && Number.isFinite(Number(item.task.dueDate))
          ? new Date(Number(item.task.dueDate)).toLocaleDateString()
          : 'None'}
      </MetadataValue>
    </Group>
  )
}

function ClickUpEditor({
  workItem,
  item,
  controls,
  children
}: {
  workItem: WorkItem
  item: TaskItem
  controls: ClickUpControls
  children: ReactNode
}): React.JSX.Element {
  const { snapshot, busy, error, run } = controls
  const binding = snapshot?.projects.find(({ id }) => id === item.projectId)?.binding
  const statusLocked = Boolean(mappedTaskStatus(binding, item.task.listId, workItem.lifecycleState))
  const editor = useClickUpWorkItemEditor(item, run, statusLocked)
  return (
    <>
      <WorkItemContentFields
        workItem={workItem}
        editor={editor}
        metadata={<TaskMetadata item={item} />}
      >
        {children}
      </WorkItemContentFields>
      <ExternalStatus
        item={item}
        snapshot={snapshot!}
        editor={editor}
        busy={busy || editor.uploading}
        locked={statusLocked}
      />
      <ClickUpContentControls item={item} editor={editor} busy={busy} run={run} />
      <ClickUpTaskNotice item={item} snapshot={snapshot!} run={run} busy={busy} />
      <ClickUpPendingChanges
        item={item}
        controls={controls}
        acceptedDescription={workItem.description}
      />
      {(editor.error || error) && <Text role="alert">{editor.error || error}</Text>}
    </>
  )
}

export function ClickUpWorkItem({
  workItem,
  children
}: {
  workItem: WorkItem
  children: ReactNode
}): React.JSX.Element {
  const controls = useClickUp()
  const item = controls.snapshot?.items.find(({ id }) => id === workItem.id)
  if (!item) return <Text role="status">{controls.error || 'Loading ClickUp task…'}</Text>
  return (
    <ClickUpEditor workItem={workItem} item={item} controls={controls}>
      {children}
    </ClickUpEditor>
  )
}
