import { Badge, Group, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import type { WorkItem } from '../models/WorkItem'
import { kanbanColumns } from '../models/kanban'
import { useSettings } from '../utils/useSettings'
import { WorkItemNameInput } from './WorkItemNameInput'
import { WorkItemDescriptionEditor } from './WorkItemDescriptionEditor'

export interface WorkItemContentEditor {
  name: string
  description: string
  setName: (name: string) => void
  setDescription: (description: string) => void
}

function WorkItemStatus({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const column = kanbanColumns.find((column) =>
    column.lifecycleStates.includes(workItem.lifecycleState)
  )!
  return (
    <Group gap="xs">
      <Badge className="!text-foreground" style={{ backgroundColor: column.color }}>
        {workItem.lifecycleState.replaceAll('_', ' ')}
      </Badge>
      <Text size="sm" className="!text-foreground-secondary">
        · {workItem.externalTask ? 'ClickUp' : 'Local'}
      </Text>
    </Group>
  )
}

function WorkItemDescriptionField({
  editor,
  onSave
}: {
  editor: WorkItemContentEditor
  onSave?: () => void
}): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onSave?.()
      }}
    >
      <WorkItemDescriptionEditor
        description={editor.description}
        onDescriptionChange={editor.setDescription}
        hideLabel
        inline
        hideToolbar={!reply.settings['workItem.richTextControls']}
      />
    </div>
  )
}

export function WorkItemContentFields({
  workItem,
  editor,
  onSave,
  metadata,
  children
}: {
  workItem: WorkItem
  editor: WorkItemContentEditor
  onSave?: () => void
  metadata?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <>
      <WorkItemNameInput value={editor.name} onChange={editor.setName} onBlur={onSave} />
      <WorkItemStatus workItem={workItem} />
      {metadata}
      <WorkItemDescriptionField editor={editor} onSave={onSave} />
      {children}
    </>
  )
}
