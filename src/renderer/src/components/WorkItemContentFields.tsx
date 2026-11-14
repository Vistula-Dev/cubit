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

function WorkItemStatus({
  workItem,
  ideaName,
  onOpenIdea
}: {
  workItem: WorkItem
  ideaName?: string
  onOpenIdea?: (id: string) => void
}): React.JSX.Element {
  const column = kanbanColumns.find((column) =>
    column.lifecycleStates.includes(workItem.lifecycleState)
  )!
  return (
    <Group gap="xs" wrap="nowrap" className="min-w-0">
      <Badge className="!text-foreground" style={{ backgroundColor: column.color }}>
        {workItem.lifecycleState.replaceAll('_', ' ')}
      </Badge>
      <Text size="sm" className="!text-foreground-secondary">
        ·{' '}
        {workItem.externalTask
          ? workItem.externalTask.vendor === 'github'
            ? 'GitHub Issues'
            : 'ClickUp'
          : 'Local'}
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
  ideaName,
  onOpenIdea,
  children
}: {
  workItem: WorkItem
  editor: WorkItemContentEditor
  onSave?: () => void
  metadata?: ReactNode
  ideaName?: string
  onOpenIdea?: (id: string) => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <>
      <WorkItemNameInput value={editor.name} onChange={editor.setName} onBlur={onSave} />
      <WorkItemStatus workItem={workItem} ideaName={ideaName} onOpenIdea={onOpenIdea} />
      {metadata}
      <WorkItemDescriptionField editor={editor} onSave={onSave} />
      {children}
    </>
  )
}
