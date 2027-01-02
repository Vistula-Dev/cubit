import { taskSourceNames } from '../../../../shared/integrations/taskSources/externalTask'
import { Badge, Group, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import type { WorkItem } from '../../models/WorkItem'
import { columnColors, getKanbanColumn } from '../../models/kanban'
import { saveOnBlur } from '../workbench/autosave'
import { useSettings } from '../workbench/useSettings'
import { RichTextEditor } from '../richTextEditor/RichTextEditor'

export interface WorkItemContentEditor {
  name: string
  description: string
  setName: (name: string) => void
  setDescription: (description: string) => void
}

function WorkItemStatus({
  workItem,
  ideaName,
  onOpenIdea
}: {
  workItem: WorkItem
  ideaName?: string
  onOpenIdea?: (id: string) => void
}): React.JSX.Element {
  const column = getKanbanColumn(workItem.lifecycleState)
  return (
    <Group gap="xs" wrap="nowrap" className="min-w-0">
      <Badge style={columnColors(column)}>{workItem.lifecycleState.replaceAll('_', ' ')}</Badge>
      <Text size="sm" className="!text-foreground-secondary">
        · {workItem.externalTask ? taskSourceNames[workItem.externalTask.vendor].label : 'Local'}
      </Text>
      {workItem.sourceSpecification && ideaName && onOpenIdea && (
        <Text size="sm" className="!text-foreground-secondary min-w-0 truncate">
          · From Idea:{' '}
          <a
            href="#"
            title={ideaName}
            className="text-foreground hover:underline"
            onClick={(event) => {
              event.preventDefault()
              onOpenIdea(workItem.sourceSpecification!.ideaId)
            }}
          >
            {ideaName}
          </a>
        </Text>
      )}
    </Group>
  )
}

export function WorkItemDescriptionField({
  value,
  onChange,
  onSave,
  sharedHistory
}: {
  value: string
  onChange: (description: string) => void
  onSave?: () => void
  sharedHistory?: boolean
}): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <div onBlur={onSave && saveOnBlur(onSave)}>
      <RichTextEditor
        description={value}
        onDescriptionChange={onChange}
        sharedHistory={sharedHistory}
        hideLabel
        inline
        hideToolbar={!reply.settings['workItem.richTextControls']}
      />
    </div>
  )
}

export function WorkItemContentFields({
  workItem,
  nameField,
  descriptionField,
  metadata,
  ideaName,
  onOpenIdea,
  children
}: {
  workItem: WorkItem
  nameField: ReactNode
  descriptionField: ReactNode
  metadata?: ReactNode
  ideaName?: string
  onOpenIdea?: (id: string) => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <>
      {nameField}
      <WorkItemStatus workItem={workItem} ideaName={ideaName} onOpenIdea={onOpenIdea} />
      {metadata}
      {descriptionField}
      {children}
    </>
  )
}
