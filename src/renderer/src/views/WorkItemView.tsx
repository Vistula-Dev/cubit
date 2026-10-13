import { Badge, Button, Stack, Text, Textarea, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { WorkItemAssistanceToggle } from '@renderer/components/WorkItemAssistanceToggle'
import { WorkItemDescriptionEditor } from '@renderer/components/WorkItemDescriptionEditor'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import type { WorkItem } from '@renderer/models/WorkItem'
import { kanbanColumns } from '@renderer/models/kanban'
import { useSettings } from '../utils/useSettings'
import { useState } from 'react'
import { useWorkItemEditor, type WorkItemEditor } from './useWorkItemEditor'

interface WorkItemViewProps {
  onClose: (permanent?: boolean) => void
  onDelete: () => void
  onEdit: (name: string, description: string, assistanceMode: boolean) => Promise<string | null>
  onOpenConversation: (conversationId: string) => void
  projectName: string
  workItem: WorkItem
}

interface PlanningConversationControls {
  conversationError: string | undefined
  opening: boolean
  openConversation: () => Promise<void>
}

function usePlanningConversation(
  editor: WorkItemEditor,
  workItem: WorkItem,
  onOpenConversation: (id: string) => void
): PlanningConversationControls {
  const [conversationError, setConversationError] = useState<string>()
  const [opening, setOpening] = useState(false)
  const openConversation = async (): Promise<void> => {
    setOpening(true)
    setConversationError(undefined)
    try {
      if (await editor.save()) return
      const reply = await window.api.conversations.request({
        action: 'bindWorkItem',
        workItemId: workItem.id
      })
      if (reply.ok && reply.conversation) onOpenConversation(reply.conversation.id)
      else setConversationError(reply.ok ? 'Conversation could not be opened.' : reply.error)
    } catch {
      setConversationError('Conversation controls are unavailable.')
    } finally {
      setOpening(false)
    }
  }
  return { conversationError, opening, openConversation }
}

function WorkItemName({ editor }: { editor: WorkItemEditor }): React.JSX.Element {
  return (
    <Textarea
      aria-label="Name"
      autosize
      minRows={1}
      value={editor.name}
      onChange={(event) => editor.setName(event.currentTarget.value)}
      onBlur={() => void editor.save()}
      styles={{
        input: {
          fontSize: '2.25rem',
          fontWeight: 700,
          lineHeight: 1.2,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          padding: 0
        }
      }}
      className="[&_textarea:focus]:!border-foreground-secondary"
    />
  )
}

function WorkItemDetailsFields({
  editor,
  workItem
}: {
  editor: WorkItemEditor
  workItem: WorkItem
}): React.JSX.Element {
  const { reply } = useSettings()
  const column = kanbanColumns.find((column) =>
    column.lifecycleStates.includes(workItem.lifecycleState)
  )!
  return (
    <>
      <WorkItemName editor={editor} />
      <Badge className="self-start !text-foreground" style={{ backgroundColor: column.color }}>
        {workItem.lifecycleState.replaceAll('_', ' ')}
      </Badge>
      <div
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) void editor.save()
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
      <WorkItemAssistanceToggle
        checked={editor.assistanceMode}
        disabled={workItem.lifecycleState !== 'draft'}
        onChange={(assistanceMode) => {
          editor.setAssistanceMode(assistanceMode)
          void editor.save()
        }}
      />
    </>
  )
}

function WorkItemActions({
  workItem,
  onDelete,
  error,
  controls
}: Pick<WorkItemViewProps, 'workItem' | 'onDelete'> & {
  error: string | null
  controls: PlanningConversationControls
}): React.JSX.Element {
  return (
    <>
      {workItem.lifecycleState === 'draft' && (
        <Button
          className="self-start !bg-foreground !text-background"
          disabled={controls.opening || !workItem.assistanceMode}
          title={!workItem.assistanceMode ? 'Enable assistance mode to start planning' : undefined}
          onClick={() => void controls.openConversation()}
        >
          Start planning
        </Button>
      )}
      {(error || controls.conversationError) && (
        <Text role="alert">{error || controls.conversationError}</Text>
      )}
      <DeleteConfirmationControl
        modal
        confirmationText="Delete this work item permanently? This will also discard all associated automation runs."
        label="Delete Work Item"
        onDelete={onDelete}
      />
    </>
  )
}

function WorkItemDetails({
  onClose,
  onDelete,
  onOpenConversation,
  projectName,
  workItem,
  editor
}: Omit<WorkItemViewProps, 'onEdit'> & { editor: WorkItemEditor }): React.JSX.Element {
  const controls = usePlanningConversation(editor, workItem, onOpenConversation)
  return (
    <Stack component="section" aria-label="Work item details" className="min-w-0" gap="lg">
      <UnstyledButton
        className="self-start text-sm !text-foreground-secondary hover:underline"
        onClick={() => onClose(false)}
        onDoubleClick={() => onClose(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            onClose(true)
          }
        }}
      >
        {projectName}
      </UnstyledButton>
      <WorkItemDetailsFields editor={editor} workItem={workItem} />
      <WorkItemActions
        workItem={workItem}
        onDelete={onDelete}
        error={editor.error}
        controls={controls}
      />
    </Stack>
  )
}

export default function WorkItemView(props: WorkItemViewProps): React.JSX.Element {
  const editor = useWorkItemEditor(props.workItem, props.onEdit)
  return (
    <main className="work-item-layout mx-auto w-full max-w-7xl p-4">
      <div className="work-item-sections">
        <WorkItemDetails {...props} editor={editor} />
        <WorkItemTimeline entries={props.workItem.timeline} />
      </div>
    </main>
  )
}
