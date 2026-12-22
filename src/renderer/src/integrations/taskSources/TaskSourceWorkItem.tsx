import { useTaskSource } from './TaskSourceContext'
import { ActionIcon, Group, Text, Tooltip } from '@mantine/core'
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  UploadSimpleIcon,
  WarningIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { mappedTaskStatus } from '../../../../shared/integrations/taskSources/externalTask'
import { WorkItemContentFields } from '../../components/workItems/WorkItemContentFields'
import type { WorkItem } from '../../models/WorkItem'
import { TaskNotice } from './TaskSourceNotices'
import { useTaskSourceEditor, type TaskSourceEditor } from './useTaskSourceEditor'
import { PendingChanges, TaskFreshness } from './PendingChanges'
import { secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'
import { TaskMetadataFields } from './TaskMetadata'
import { ClickUpDeliveryEvidence } from '../clickup/ClickUpDeliveryEvidence'
import { UnlinkTask } from './UnlinkTask'

type TaskItem = TaskSourceSnapshot['items'][number]
interface TaskControlAction {
  label: string
  icon: typeof ArrowClockwiseIcon
  disabled: boolean
  onClick: () => void
}

function TaskIconButton({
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

function taskControlActions(
  item: TaskItem,
  editor: TaskSourceEditor,
  busy: boolean,
  run: TaskSourceControls['run']
): TaskControlAction[] {
  const disabled = busy || editor.uploading
  return [
    {
      label: `Refresh ${item.task.vendor === 'github' ? 'GitHub Issue' : 'ClickUp task'}`,
      icon: ArrowClockwiseIcon,
      disabled,
      onClick: () => void run({ action: 'refresh', workItemId: item.id })
    },
    {
      label: `Upload ${item.task.vendor === 'github' ? 'GitHub Issue' : 'ClickUp'} changes`,
      icon: UploadSimpleIcon,
      disabled: disabled || !editor.dirty,
      onClick: () => void editor.upload()
    },
    {
      label: `Discard ${item.task.vendor === 'github' ? 'GitHub Issue' : 'ClickUp'} changes`,
      icon: ArrowCounterClockwiseIcon,
      disabled: disabled || !editor.dirty,
      onClick: editor.discard
    }
  ]
}

function ContentChangedWarning(): React.JSX.Element {
  const { label } = useTaskSource()
  return (
    <Tooltip
      multiline
      w={320}
      label={`${label} content changed. Discard your draft to load current content before uploading.`}
      classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
    >
      <span
        role="img"
        aria-label={`${label} content changed`}
        tabIndex={0}
        className="inline-flex text-kanban-planning"
      >
        <WarningIcon size={18} weight="fill" aria-hidden />
      </span>
    </Tooltip>
  )
}

function TaskContentControls({
  item,
  editor,
  controls
}: {
  item: TaskItem
  editor: TaskSourceEditor
  controls: TaskSourceControls
}): React.JSX.Element {
  const actions = taskControlActions(item, editor, controls.busy, controls.run)
  return (
    <Group
      gap="xs"
      aria-label={item.task.vendor === 'github' ? 'GitHub Issue controls' : 'ClickUp task controls'}
    >
      <TaskIconButton
        label={item.task.vendor === 'github' ? 'Open in GitHub' : 'Open in ClickUp'}
        href={item.task.url}
      >
        <ArrowSquareOutIcon size={18} />
      </TaskIconButton>
      {actions.map(({ icon: Icon, ...action }) => (
        <TaskIconButton key={action.label} {...action}>
          <Icon size={18} />
        </TaskIconButton>
      ))}
      <UnlinkTask
        workItemId={item.id}
        controls={controls}
        disabled={controls.busy || editor.uploading || editor.dirty}
      />
      {editor.changed && editor.dirty && <ContentChangedWarning />}
      <TaskFreshness item={item} controls={controls} />
    </Group>
  )
}

function TaskSourceEditorView({
  workItem,
  item,
  controls,
  children
}: {
  workItem: WorkItem
  item: TaskItem
  controls: TaskSourceControls
  children: ReactNode
}): React.JSX.Element {
  const { snapshot, busy, error, run } = controls
  const binding = snapshot?.projects.find(({ id }) => id === item.projectId)?.binding
  const statusLocked =
    item.task.vendor === 'clickup' &&
    Boolean(mappedTaskStatus(binding, item.task.listId, workItem.lifecycleState))
  const editor = useTaskSourceEditor(item, run, statusLocked)
  return (
    <>
      <WorkItemContentFields
        workItem={workItem}
        editor={editor}
        metadata={
          <TaskMetadataFields
            key={`${item.task.id}:${item.task.accountId}:${item.task.listId}`}
            item={item}
            controls={controls}
            statusLocked={statusLocked}
            editor={editor}
          />
        }
      >
        {children}
      </WorkItemContentFields>
      <TaskContentControls item={item} editor={editor} controls={controls} />
      <TaskNotice item={item} snapshot={snapshot!} run={run} busy={busy} />
      <PendingChanges
        item={item}
        controls={controls}
        acceptedDescription={workItem.description}
        fromIdea={Boolean(workItem.executionInput)}
      />
      {item.task.vendor === 'clickup' && (
        <ClickUpDeliveryEvidence workItem={workItem} item={item} controls={controls} />
      )}
      {(editor.error || error) && <Text role="alert">{editor.error || error}</Text>}
    </>
  )
}

export function TaskSourceWorkItem({
  workItem,
  children
}: {
  workItem: WorkItem
  children: ReactNode
}): React.JSX.Element {
  const controls = useTaskSourceControls()
  const item = controls.snapshot?.items.find(({ id }) => id === workItem.id)
  if (!item) return <Text role="status">{controls.error || 'Loading external task…'}</Text>
  return (
    <TaskSourceEditorView workItem={workItem} item={item} controls={controls}>
      {children}
    </TaskSourceEditorView>
  )
}
