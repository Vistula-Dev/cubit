import { Button, Group, Select, Text } from '@mantine/core'
import { useId, useState, type ReactNode } from 'react'
import {
  taskSyncEvents,
  type TaskSourceList,
  type TaskSyncEvent
} from '../../../../shared/integrations/taskSources/externalTask'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceControls } from './useTaskSourceControls'
import { stageLabels, statusLabel } from './statusLabel'
import { buttonClass, inputClasses } from '../../components/controlClasses'

/** What a control needs to read and change the task source of a Project. */
export interface ProjectBindingProps {
  projectId: string
  snapshot: TaskSourceSnapshot
  run: TaskSourceControls['run']
  busy: boolean
}
interface ListSyncFieldsProps extends ProjectBindingProps {
  list: TaskSourceList
  commentFallback?: boolean
  /** Settings that only one tracker has. */
  children?: ReactNode
}

function StatusMappingRow({
  event,
  list,
  onChange,
  disabled
}: {
  event: TaskSyncEvent
  list: TaskSourceList
  onChange: (list: TaskSourceList) => void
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

/** Names what a save adds to the updates that the user already allowed for the Project. */
function AddedUpdates({
  saved,
  draft
}: {
  saved: TaskSourceList
  draft: TaskSourceList
}): React.JSX.Element | null {
  const added = taskSyncEvents.filter(
    (event) => draft.mappings[event] && draft.mappings[event] !== saved.mappings[event]
  )
  if (!added.length) return null
  return (
    <Text size="sm" role="status">
      Saving also sends right after a stage change:{' '}
      {added
        .map((event) => `${stageLabels[event]} → ${statusLabel(draft.mappings[event]!)}`)
        .join(', ')}
      .
    </Text>
  )
}

async function saveList(draft: TaskSourceList, props: ListSyncFieldsProps): Promise<void> {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  if (!saved) return
  await props.run({
    action: 'bind',
    projectId: props.projectId,
    binding: {
      ...saved,
      commentFallback: props.commentFallback ?? saved.commentFallback,
      lists: saved.lists.map((current) => (current.id === draft.id ? draft : current))
    }
  })
}

/** Maps Cubit's stages to the statuses or labels of one List. */
export function ListSyncFields(props: ListSyncFieldsProps): React.JSX.Element {
  const { list, commentFallback } = props
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  const [draft, setDraft] = useState(list)
  const changed =
    JSON.stringify(draft) !== JSON.stringify(list) ||
    (commentFallback !== undefined && commentFallback !== saved?.commentFallback)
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
      {props.children}
      {saved?.stageUpdates === 'stage' && <AddedUpdates saved={list} draft={draft} />}
      <Button
        className={`${buttonClass} self-start`}
        disabled={props.busy || !props.snapshot.account || !changed}
        onClick={() => void saveList(draft, props)}
      >
        Save
      </Button>
    </>
  )
}
