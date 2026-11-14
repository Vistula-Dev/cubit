import { useTaskSource } from '../TaskSourceContext'
import { Group, MultiSelect, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core'
import { CalendarBlankIcon, FlagIcon, ListChecksIcon, UserIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { clickUpPriorities } from '../../../../shared/integrations/clickup/metadata'
import { ClickUpAssigneePicker } from './ClickUpAssigneePicker'
import type { ClickUpTaskItem } from './clickUpMetadata'
import { clickUpLabel } from './clickUpLabels'
import { inputClasses, type useClickUp } from './useClickUp'
import type { ClickUpWorkItemEditor } from './useClickUpWorkItemEditor'
import { useClickUpTaskOptions } from './useClickUpTaskOptions'

interface MetadataProps {
  item: ClickUpTaskItem
  controls: ReturnType<typeof useClickUp>
  statusLocked: boolean
  editor: ClickUpWorkItemEditor
}
type MetadataEditor = ClickUpWorkItemEditor
type TaskOptions = ReturnType<typeof useClickUpTaskOptions>

function MetadataField({
  label,
  tooltip = label,
  icon: Icon,
  children
}: {
  label: string
  tooltip?: string
  icon: typeof UserIcon
  children: ReactNode
}): React.JSX.Element {
  return (
    <Group gap={6} wrap="nowrap" className="min-w-0 flex-1">
      <Tooltip
        label={tooltip}
        classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
      >
        <span
          role="img"
          aria-label={label}
          tabIndex={0}
          className="inline-flex shrink-0 !text-foreground-secondary"
        >
          <Icon size={18} aria-hidden />
        </span>
      </Tooltip>
      {children}
    </Group>
  )
}

interface MetadataFieldProps {
  editor: MetadataEditor
  disabled: boolean
}

function StatusField({
  statusLocked,
  editor,
  source,
  disabled
}: MetadataFieldProps & {
  statusLocked: boolean
  source: TaskOptions
}): React.JSX.Element {
  const { label, vendor } = useTaskSource()
  return (
    <MetadataField
      label={`${label} status`}
      icon={ListChecksIcon}
      tooltip={
        statusLocked
          ? 'ClickUp status is controlled by the mapping for the current Cubit stage.'
          : `${label} status (separate from development stage)`
      }
    >
      <Select
        aria-label={vendor === 'github' ? 'Issue state' : 'ClickUp status'}
        className="min-w-0 flex-1"
        classNames={inputClasses}
        allowDeselect={false}
        disabled={disabled || statusLocked || !source.options}
        value={editor.metadata.status}
        data={[...new Set([editor.metadata.status, ...(source.options?.statuses ?? [])])].map(
          (value) => ({ value, label: clickUpLabel(value) })
        )}
        onChange={(status) => {
          if (status) editor.updateMetadata({ status })
        }}
        comboboxProps={{ withinPortal: false }}
      />
    </MetadataField>
  )
}

function AssigneeField({
  item,
  controls,
  editor,
  source,
  disabled
}: MetadataProps & MetadataFieldProps & { source: TaskOptions }): React.JSX.Element {
  const members = [
    ...new Map(
      [...item.task.assignees, ...(source.options?.members ?? [])].map((member) => [
        member.id,
        member
      ])
    ).values()
  ]
  return (
    <MetadataField label="Assigned" icon={UserIcon}>
      <ClickUpAssigneePicker
        members={members}
        selected={editor.metadata.assigneeIds}
        multiple={source.options?.multipleAssignees ?? false}
        accountId={controls.snapshot?.account?.id ?? item.task.accountId}
        disabled={disabled || !source.options}
        onChange={(assigneeIds) => editor.updateMetadata({ assigneeIds })}
      />
    </MetadataField>
  )
}

function PriorityField({ editor, disabled }: MetadataFieldProps): React.JSX.Element {
  return (
    <MetadataField label="Priority" icon={FlagIcon}>
      <Select
        aria-label="ClickUp priority"
        className="min-w-0 flex-1"
        classNames={inputClasses}
        allowDeselect={false}
        disabled={disabled}
        value={editor.metadata.priority === null ? 'none' : String(editor.metadata.priority)}
        data={[
          { value: 'none', label: 'None' },
          ...clickUpPriorities.map((value, index) => ({
            value: String(index + 1),
            label: clickUpLabel(value)
          }))
        ]}
        onChange={(priority) => {
          if (priority)
            editor.updateMetadata({ priority: priority === 'none' ? null : Number(priority) })
        }}
        comboboxProps={{ withinPortal: false }}
      />
    </MetadataField>
  )
}

function DueDateField({ editor, disabled }: MetadataFieldProps): React.JSX.Element {
  return (
    <MetadataField label="Due date" icon={CalendarBlankIcon}>
      <TextInput
        spellCheck={false}
        type="date"
        className="min-w-0 flex-1"
        aria-label="ClickUp due date"
        classNames={inputClasses}
        disabled={disabled}
        value={editor.metadata.dueDate}
        onChange={(event) => editor.updateMetadata({ dueDate: event.currentTarget.value })}
      />
    </MetadataField>
  )
}

function IssueLabels({
  item,
  controls,
  editor,
  disabled
}: MetadataProps & { disabled: boolean }): React.JSX.Element {
  const list = controls.snapshot?.projects
    .find(({ id }) => id === item.projectId)
    ?.binding?.lists.find(({ id }) => id === item.task.listId)
  return (
    <MultiSelect
      label="Issue labels"
      classNames={inputClasses}
      searchable
      data={[...new Set([...(list?.statuses ?? []), ...editor.metadata.labels])]}
      value={editor.metadata.labels}
      onChange={(labels) => editor.updateMetadata({ labels })}
      disabled={disabled}
    />
  )
}

export function ClickUpTaskMetadata(props: MetadataProps): React.JSX.Element {
  const { label } = useTaskSource()
  const editor = props.editor
  const source = useClickUpTaskOptions(props.item)
  const disabled = props.controls.busy || editor.uploading || Boolean(props.item.task.pendingEdit)
  return (
    <Stack gap="xs">
      <Stack
        gap="sm"
        aria-label={`${label} task metadata`}
        onFocus={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) source.refresh()
        }}
      >
        <Group gap="sm" wrap="nowrap">
          <StatusField
            statusLocked={props.statusLocked}
            editor={editor}
            source={source}
            disabled={disabled}
          />
          <AssigneeField {...props} editor={editor} source={source} disabled={disabled} />
        </Group>
        {props.item.task.vendor === 'github' ? (
          <IssueLabels {...props} disabled={disabled} />
        ) : (
          <Group gap="sm" wrap="nowrap">
            <PriorityField editor={editor} disabled={disabled} />
            <DueDateField editor={editor} disabled={disabled} />
          </Group>
        )}
      </Stack>
      {source.error && <Text role="alert">{source.error}</Text>}
    </Stack>
  )
}
