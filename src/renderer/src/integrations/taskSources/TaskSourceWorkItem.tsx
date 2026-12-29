import { useTaskSource } from './taskSourceContext'
import { Group, Text, Tooltip } from '@mantine/core'
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  UploadSimpleIcon,
  WarningIcon
} from '@phosphor-icons/react'
import type { ComponentType, ReactNode } from 'react'
import { mappedTaskStatus } from '../../../../shared/integrations/taskSources/externalTask'
import {
  WorkItemContentFields,
  WorkItemDescriptionField
} from '../../components/workItems/WorkItemContentFields'
import { WorkItemNameInput } from '../../components/workItems/WorkItemNameInput'
import type { WorkItem } from '../../models/WorkItem'
import { TaskNotice } from './TaskSourceNotices'
import { useTaskSourceEditor, type TaskSourceEditor } from './useTaskSourceEditor'
import { PendingChanges, TaskFreshness } from './PendingChanges'
import { secondaryClass } from '../../components/controlClasses'
import type { TaskItem } from './metadataDraft'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'
import { TaskMetadataFields } from './TaskMetadata'
import { IconButton } from '../../components/IconButton'
import { UnlinkTask } from './UnlinkTask'

/** What a part of a linked Work Item that only one tracker has receives. */
export interface TaskPartProps {
  workItem: WorkItem
  item: TaskItem
  controls: TaskSourceControls
}
interface TaskParts {
  /** How a changed remote description can be handled. */
  ScopeActions?: ComponentType<TaskPartProps>
  /** What Cubit reports to the task about its delivery. */
  Delivery?: ComponentType<TaskPartProps>
}
interface TaskControlAction {
  label: string
  icon: typeof ArrowClockwiseIcon
  disabled: boolean
  onClick: () => void
}

function taskControlActions(
  taskLabel: string,
  item: TaskItem,
  editor: TaskSourceEditor,
  busy: boolean,
  run: TaskSourceControls['run']
): TaskControlAction[] {
  const disabled = busy || editor.uploading
  return [
    {
      label: `Refresh ${taskLabel}`,
      icon: ArrowClockwiseIcon,
      disabled,
      onClick: () => void run({ action: 'refresh', workItemId: item.id })
    },
    {
      label: `Upload ${taskLabel} changes`,
      icon: UploadSimpleIcon,
      disabled: disabled || !editor.dirty,
      onClick: () => void editor.upload()
    },
    {
      label: `Discard ${taskLabel} changes`,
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
  const { taskLabel, site } = useTaskSource()
  const actions = taskControlActions(taskLabel, item, editor, controls.busy, controls.run)
  return (
    <Group gap="xs" aria-label={`${taskLabel} controls`}>
      <IconButton
        label={`Open in ${site}`}
        icon={<ArrowSquareOutIcon size={18} />}
        className={secondaryClass}
        href={item.task.url}
      />
      {actions.map(({ icon: Icon, ...action }) => (
        <IconButton
          key={action.label}
          {...action}
          icon={<Icon size={18} />}
          className={secondaryClass}
        />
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
  children,
  ScopeActions,
  Delivery
}: TaskPartProps & TaskParts & { children: ReactNode }): React.JSX.Element {
  const { snapshot, busy, error, run } = controls
  const binding = snapshot?.projects.find(({ id }) => id === item.projectId)?.binding
  const statusLocked =
    item.task.vendor === 'clickup' &&
    Boolean(mappedTaskStatus(binding, item.task.listId, workItem.lifecycleState))
  const editor = useTaskSourceEditor(item, run, statusLocked)
  const part = { workItem, item, controls }
  return (
    <>
      <WorkItemContentFields
        workItem={workItem}
        nameField={<WorkItemNameInput value={editor.name} onChange={editor.setName} />}
        descriptionField={
          <WorkItemDescriptionField value={editor.description} onChange={editor.setDescription} />
        }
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
        scopeActions={ScopeActions && <ScopeActions {...part} />}
      />
      {Delivery && <Delivery {...part} />}
      {(editor.error || error) && <Text role="alert">{editor.error || error}</Text>}
    </>
  )
}

export function TaskSourceWorkItem({
  workItem,
  children,
  ...parts
}: TaskParts & {
  workItem: WorkItem
  children: ReactNode
}): React.JSX.Element {
  const controls = useTaskSourceControls()
  const item = controls.snapshot?.items.find(({ id }) => id === workItem.id)
  if (!item) return <Text role="status">{controls.error || 'Loading external task…'}</Text>
  return (
    <TaskSourceEditorView workItem={workItem} item={item} controls={controls} {...parts}>
      {children}
    </TaskSourceEditorView>
  )
}
