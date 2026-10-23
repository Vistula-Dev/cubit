import { StartPlanningModal } from '../components/StartPlanningModal'
import { ClickUpWorkItem } from '../integrations/clickup/ClickUpWorkItem'
import { GitHubWorkItemSummary } from '../integrations/github/GitHubWorkItemSummary'
import { WorkItemNameInput } from '@renderer/components/WorkItemNameInput'
import { Badge, Button, Stack, Text, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { WorkItemAssistanceToggle } from '@renderer/components/WorkItemAssistanceToggle'
import { WorkItemDescriptionEditor } from '@renderer/components/WorkItemDescriptionEditor'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import { WorkItemConversations } from '@renderer/components/WorkItemConversations'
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
  implementationConversationId: string | null
  planningConversationId: string | null
  projectName: string
  workItem: WorkItem
}

interface PlanningConversationControls {
  modalOpened: boolean
  closeModal: () => void
  started: (id: string) => void
  conversationError: string | undefined
  opening: boolean
  openConversation: (conversationId?: string) => Promise<void>
}

function usePlanningConversation(
  editor: WorkItemEditor,
  onOpenConversation: (id: string) => void
): PlanningConversationControls {
  const [conversationError, setConversationError] = useState<string>()
  const [modalOpened, setModalOpened] = useState(false)
  const [opening, setOpening] = useState(false)
  const openConversation = async (conversationId?: string): Promise<void> => {
    setOpening(true)
    setConversationError(undefined)
    try {
      if (await editor.save()) return
      if (conversationId) onOpenConversation(conversationId)
      else setModalOpened(true)
    } catch {
      setConversationError('Conversation controls are unavailable.')
    } finally {
      setOpening(false)
    }
  }
  return {
    conversationError,
    opening,
    openConversation,
    modalOpened,
    closeModal: () => setModalOpened(false),
    started: (id) => {
      setModalOpened(false)
      onOpenConversation(id)
    }
  }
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
      {!workItem.externalTask && (
        <WorkItemNameInput
          value={editor.name}
          onChange={editor.setName}
          onBlur={() => void editor.save()}
        />
      )}
      <Badge className="self-start !text-foreground" style={{ backgroundColor: column.color }}>
        {workItem.lifecycleState.replaceAll('_', ' ')}
      </Badge>
      {!workItem.externalTask && (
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
      )}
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
      {workItem.assistanceMode && workItem.lifecycleState === 'draft' && (
        <Button
          className="self-start !bg-foreground !text-background"
          disabled={controls.opening}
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
  implementationConversationId,
  planningConversationId,
  projectName,
  workItem,
  editor
}: Omit<WorkItemViewProps, 'onEdit'> & { editor: WorkItemEditor }): React.JSX.Element {
  const controls = usePlanningConversation(editor, onOpenConversation)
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
      {controls.modalOpened && (
        <StartPlanningModal
          workItemId={workItem.id}
          onClose={controls.closeModal}
          onStarted={controls.started}
        />
      )}
      <WorkItemDetailsFields editor={editor} workItem={workItem} />
      {workItem.externalTask && <ClickUpWorkItem workItemId={workItem.id} />}
      <GitHubWorkItemSummary
        key={workItem.id}
        projectId={workItem.projectId}
        workItemId={workItem.id}
      />
      <WorkItemConversations
        assistanceMode={workItem.assistanceMode}
        planningConversationId={planningConversationId}
        implementationConversationId={implementationConversationId}
        onOpenConversation={(id) => void controls.openConversation(id)}
      />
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
