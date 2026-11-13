import { TaskSourceContext } from '../integrations/TaskSourceContext'
import { IssueBrowser } from '../integrations/github/IssueBrowser'
import WorkItemSource from '../components/WorkItemSource'
import { DiagnosticExport } from '../components/DiagnosticExport'
import { StartPlanningModal } from '../components/StartPlanningModal'
import { ClickUpWorkItem } from '../integrations/clickup/ClickUpWorkItem'
import { ClickUpPublicationControls } from '../integrations/clickup/ClickUpPublicationControls'
import { GitHubWorkItemSummary } from '../integrations/github/GitHubWorkItemSummary'
import { WorkItemContentFields } from '../components/WorkItemContentFields'
import { Button, Stack, Text, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { WorkItemAssistanceToggle } from '@renderer/components/WorkItemAssistanceToggle'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import { WorkItemConversations } from '@renderer/components/WorkItemConversations'
import type { WorkItem } from '@renderer/models/WorkItem'
import { useState } from 'react'
import { useWorkItemEditor, type WorkItemEditor } from './useWorkItemEditor'

interface WorkItemViewProps {
  onOpenIdea: (ideaId: string) => void
  ideaName?: string
  onClose: (permanent?: boolean) => void
  onDelete: () => void
  onEdit: (name: string, description: string, assistanceMode: boolean) => Promise<string | null>
  onOpenConversation: (conversationId: string) => void
  implementationConversationId: string | null
  reviewConversationId: string | null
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
  const openConversation = (conversationId?: string): Promise<void> => {
    setOpening(true)
    setConversationError(undefined)
    return editor
      .save()
      .then((saveError) => {
        if (saveError) return
        if (conversationId) onOpenConversation(conversationId)
        else setModalOpened(true)
      })
      .catch(() => setConversationError('Conversation controls are unavailable.'))
      .finally(() => setOpening(false))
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
  workItem,
  ideaName,
  onOpenIdea
}: {
  editor: WorkItemEditor
  workItem: WorkItem
  ideaName?: string
  onOpenIdea: (id: string) => void
}): React.JSX.Element {
  const assistance = (
    <WorkItemAssistanceToggle
      checked={editor.assistanceMode}
      disabled={workItem.lifecycleState !== 'draft'}
      onChange={(assistanceMode) => {
        editor.setAssistanceMode(assistanceMode)
        void editor.save()
      }}
    />
  )
  return workItem.externalTask ? (
    <TaskSourceContext.Provider value={workItem.externalTask.vendor}>
      <ClickUpWorkItem workItem={workItem}>{assistance}</ClickUpWorkItem>
    </TaskSourceContext.Provider>
  ) : (
    <WorkItemContentFields
      workItem={workItem}
      editor={editor}
      ideaName={ideaName}
      onOpenIdea={onOpenIdea}
      onSave={() => void editor.save()}
    >
      {assistance}
      <ClickUpPublicationControls projectId={workItem.projectId} workItemId={workItem.id} />
      <TaskSourceContext.Provider value="github">
        <ClickUpPublicationControls projectId={workItem.projectId} workItemId={workItem.id} />
        <IssueBrowser projectId={workItem.projectId} workItemId={workItem.id} />
      </TaskSourceContext.Provider>
    </WorkItemContentFields>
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
      <DiagnosticExport workItemId={workItem.id} />
    </>
  )
}

function WorkItemProjectLink({
  projectName,
  onClose
}: Pick<WorkItemViewProps, 'projectName' | 'onClose'>): React.JSX.Element {
  return (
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
  )
}

function WorkItemPlanningModal({
  workItemId,
  controls
}: {
  workItemId: string
  controls: PlanningConversationControls
}): React.JSX.Element | null {
  return controls.modalOpened ? (
    <StartPlanningModal
      workItemId={workItemId}
      onClose={controls.closeModal}
      onStarted={controls.started}
    />
  ) : null
}

function WorkItemDetails({
  onClose,
  onOpenIdea,
  ideaName,
  onDelete,
  onOpenConversation,
  implementationConversationId,
  reviewConversationId,
  planningConversationId,
  projectName,
  workItem,
  editor
}: Omit<WorkItemViewProps, 'onEdit'> & { editor: WorkItemEditor }): React.JSX.Element {
  const controls = usePlanningConversation(editor, onOpenConversation)
  return (
    <Stack component="section" aria-label="Work item details" className="min-w-0" gap="lg">
      <WorkItemProjectLink projectName={projectName} onClose={onClose} />
      <WorkItemPlanningModal workItemId={workItem.id} controls={controls} />
      <WorkItemDetailsFields
        editor={editor}
        workItem={workItem}
        ideaName={ideaName}
        onOpenIdea={onOpenIdea}
      />
      <WorkItemSource workItem={workItem} />
      <GitHubWorkItemSummary
        key={workItem.id}
        projectId={workItem.projectId}
        workItemId={workItem.id}
      />
      <WorkItemConversations
        assistanceMode={workItem.assistanceMode}
        planningConversationId={planningConversationId}
        implementationConversationId={implementationConversationId}
        reviewConversationId={reviewConversationId}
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
