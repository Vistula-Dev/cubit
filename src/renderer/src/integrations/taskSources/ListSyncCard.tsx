import { CollapsibleCard } from '../../components/CollapsibleCard'
import { useTaskSource } from './TaskSourceContext'
import { Button, Checkbox, Group, Select, Stack, Text } from '@mantine/core'
import { useId, useState } from 'react'
import {
  taskSyncEvents,
  type TaskSourceBinding,
  type TaskSyncEvent
} from '../../../../shared/integrations/taskSources/externalTask'
import type { ClickUpProjectBindingProps } from '../clickup/ClickUpProjectLists'
import { statusLabel } from './statusLabel'
import { buttonClass, inputClasses } from '../../components/controlClasses'

type ListBinding = TaskSourceBinding['lists'][number]
interface ListSyncCardProps extends ClickUpProjectBindingProps {
  list: ListBinding
  commentFallback: boolean
  onCommentFallbackChange: (checked: boolean) => void
}
const stageLabels: Record<TaskSyncEvent, string> = {
  planning: 'Planning',
  implementing: 'Implementation',
  review: 'Review',
  completed: 'Completed'
}

function StatusMappingRow({
  event,
  list,
  onChange,
  disabled
}: {
  event: TaskSyncEvent
  list: ListBinding
  onChange: (list: ListBinding) => void
  disabled: boolean
}): React.JSX.Element {
  const id = useId()
  return (
    <Group gap="sm" wrap="nowrap">
      <Text component="label" htmlFor={id} size="sm" className="w-32 shrink-0">
        {stageLabels[event]}
      </Text>
      <Select
        id={id}
        className="min-w-0 flex-1"
        classNames={{ ...inputClasses, section: '!text-foreground-secondary' }}
        clearable
        clearButtonProps={{
          'aria-label': `Clear ${stageLabels[event]} mapping`,
          className:
            '!bg-transparent !text-foreground-secondary hover:!bg-transparent hover:!text-foreground'
        }}
        disabled={disabled}
        placeholder="No automatic update"
        data={list.statuses.map((value) => ({ value, label: statusLabel(value) }))}
        value={list.mappings[event] ?? null}
        onChange={(status) => {
          const mappings = { ...list.mappings }
          if (status) mappings[event] = status
          else delete mappings[event]
          onChange({ ...list, mappings })
        }}
      />
    </Group>
  )
}

function CommentPermission({
  checked,
  onChange,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <Checkbox
      classNames={{
        input: '!bg-background !border-foreground-secondary',
        label: '!text-foreground',
        icon: '!text-foreground',
        description: '!text-foreground-secondary'
      }}
      label="Post PR links as ClickUp comments (fallback)"
      description="Applies to all Lists in this Project; task assignees and watchers may be notified. Leave off for native linking."
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  )
}

async function saveList(draft: ListBinding, props: ListSyncCardProps): Promise<void> {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  if (!saved) return
  await props.run({
    action: 'bind',
    projectId: props.projectId,
    binding: {
      ...saved,
      commentFallback: props.commentFallback,
      lists: saved.lists.map((current) => (current.id === draft.id ? draft : current))
    }
  })
}

function ListSyncFields(props: ListSyncCardProps): React.JSX.Element {
  const { vendor } = useTaskSource()
  const { list } = props
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  const [draft, setDraft] = useState(list)
  return (
    <>
      {taskSyncEvents.map((event) => (
        <StatusMappingRow
          key={event}
          event={event}
          list={draft}
          onChange={setDraft}
          disabled={props.busy}
        />
      ))}
      {vendor === 'clickup' && (
        <CommentPermission
          checked={props.commentFallback}
          disabled={props.busy}
          onChange={props.onCommentFallbackChange}
        />
      )}
      <Button
        className={`${buttonClass} self-start`}
        disabled={
          props.busy ||
          !props.snapshot.account ||
          (JSON.stringify(draft) === JSON.stringify(list) &&
            props.commentFallback === saved?.commentFallback)
        }
        onClick={() => void saveList(draft, props)}
      >
        Save
      </Button>
    </>
  )
}

export function ListSyncCard(props: ListSyncCardProps): React.JSX.Element {
  const { vendor } = useTaskSource()
  if (vendor === 'github')
    return (
      <CollapsibleCard title={props.list.name}>
        <ListSyncFields {...props} />
      </CollapsibleCard>
    )
  return (
    <Stack
      role="group"
      aria-label={`${props.list.name} automatic status updates`}
      gap="sm"
      className="rounded-md border border-foreground-secondary/20 p-3"
    >
      <Text fw={600}>{props.list.name}</Text>
      <ListSyncFields {...props} />
    </Stack>
  )
}
