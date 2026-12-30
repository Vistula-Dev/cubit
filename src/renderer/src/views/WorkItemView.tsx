import { ArchiveControl, RestoreButton } from '../components/workItems/ArchivedWorkItems'
import { AssistantMarkdown } from '../components/AssistantMarkdown'
import { ArchiveConversationContext } from '../components/workItems/archiveConversationContext'
import { TaskSourceContext } from '../integrations/taskSources/taskSourceContext'
import { IssueBrowser } from '../integrations/github/IssueBrowser'
import { WorkItemSource } from '../components/workItems/WorkItemSource'
import { DiagnosticExport } from '../components/diagnostics/DiagnosticExport'
import { StartPlanningModal } from '../components/conversations/stages/StartPlanningModal'
import { ClickUpLinkForm } from '../integrations/clickup/ClickUpLinkForm'
import { PublicationControls } from '../integrations/taskSources/PublicationControls'
import { GitHubWorkItemSummary } from '../integrations/github/GitHubWorkItemSummary'
import { WorkItemContentFields } from '../components/workItems/WorkItemContentFields'
import { Button, Group, Stack, Text, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '../components/DeleteConfirmationControl'
import {
  WorkItemComparison,
  WorkItemDraftAssistance,
  WorkItemDraftDescription,
  WorkItemDraftName,
  WorkItemDraftNotices,
  WorkItemUnsavedLabel
} from '../components/workItems/WorkItemDraftFields'
import { WorkItemTimeline } from '../components/workItems/WorkItemTimeline'
import {
  WorkItemConversations,
  type WorkItemConversationIds
} from '../components/workItems/WorkItemConversations'
import type { WorkItem } from '../models/WorkItem'
import { lazy, Suspense, useState } from 'react'
import {
  useWorkItemEditor,
  type EditWorkItem,
  type WorkItemEditor
} from '../components/workItems/useWorkItemEditor'

const ClickUpWorkItem = lazy(() =>
  import('../integrations/clickup/ClickUpWorkItem').then(({ ClickUpWorkItem }) => ({
    default: ClickUpWorkItem
  }))
)
const TaskSourceWorkItem = lazy(() =>
  import('../integrations/taskSources/TaskSourceWorkItem').then(({ TaskSourceWorkItem }) => ({
    default: TaskSourceWorkItem
  }))
)

interface WorkItemViewProps {
  onOpenIdea: (ideaId: string) => void
  ideaName?: string
  onClose: (permanent?: boolean) => void
  onDelete: () => void
  onEdit: EditWorkItem
  onOpenConversation: (conversationId: string) => void
  conversationIds: WorkItemConversationIds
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
  const assistance = <WorkItemDraftAssistance workItem={workItem} editor={editor} />
  const vendor = workItem.externalTask?.vendor
  if (vendor) {
    const LinkedWorkItem = vendor === 'clickup' ? ClickUpWorkItem : TaskSourceWorkItem
    return (
      <TaskSourceContext.Provider value={vendor}>
        <Suspense fallback={<Text>Loading task...</Text>}>
          <LinkedWorkItem workItem={workItem}>{assistance}</LinkedWorkItem>
        </Suspense>
      </TaskSourceContext.Provider>
    )
  }
  return (
    <WorkItemContentFields
      workItem={workItem}
      nameField={<WorkItemDraftName workItem={workItem} editor={editor} />}
      descriptionField={<WorkItemDraftDescription workItem={workItem} editor={editor} />}
      ideaName={ideaName}
      onOpenIdea={onOpenIdea}
    >
      {assistance}
      <TaskSourceContext.Provider value="clickup">
        <PublicationControls
          projectId={workItem.projectId}
          workItemId={workItem.id}
          LinkForm={ClickUpLinkForm}
        />
      </TaskSourceContext.Provider>
      <TaskSourceContext.Provider value="github">
        <PublicationControls projectId={workItem.projectId} workItemId={workItem.id} />
        <IssueBrowser projectId={workItem.projectId} workItemId={workItem.id} />
      </TaskSourceContext.Provider>
    </WorkItemContentFields>
  )
}

function WorkItemActions({
  workItem,
  onDelete,
  save,
  error,
  controls
}: Pick<WorkItemViewProps, 'workItem' | 'onDelete'> & {
  save: WorkItemEditor['save']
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
      <Text size="sm" className="!text-foreground-secondary">
        Archive hides the Work Item and keeps everything. Delete removes its Runs and Conversations
        from Cubit.
      </Text>
      <Group>
        <ArchiveControl item={workItem} save={save} />
        <DeleteConfirmationControl
          modal
          confirmationText="Delete this work item permanently? This will also discard all associated automation runs."
          label="Delete Work Item"
          onDelete={onDelete}
        />
      </Group>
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
      className="min-w-0 truncate text-sm !text-foreground-secondary hover:underline"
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
  conversationIds,
  projectName,
  workItem,
  editor
}: Omit<WorkItemViewProps, 'onEdit'> & { editor: WorkItemEditor }): React.JSX.Element {
  const controls = usePlanningConversation(editor, onOpenConversation)
  return (
    <Stack component="section" aria-label="Work item details" className="min-w-0" gap="lg">
      <Group gap="xs" wrap="nowrap">
        <WorkItemProjectLink projectName={projectName} onClose={onClose} />
        <WorkItemUnsavedLabel workItem={workItem} editor={editor} />
      </Group>
      <WorkItemDraftNotices workItem={workItem} draft={editor.draft} />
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
        conversationIds={conversationIds}
        onOpenConversation={(id) => void controls.openConversation(id)}
      />
      <ArchiveConversationContext.Provider value={onOpenConversation}>
        <WorkItemActions
          save={editor.save}
          workItem={workItem}
          onDelete={onDelete}
          error={editor.error}
          controls={controls}
        />
      </ArchiveConversationContext.Provider>
    </Stack>
  )
}

function ArchivedDetails({
  workItem,
  projectName,
  onClose,
  conversationIds,
  onOpenConversation
}: WorkItemViewProps): React.JSX.Element {
  return (
    <Stack component="section" aria-label="Work item details" className="min-w-0">
      <WorkItemProjectLink projectName={projectName} onClose={onClose} />
      <Text fw={700}>{workItem.name}</Text>
      <RestoreButton item={workItem} />
      <AssistantMarkdown content={workItem.description} />
      <WorkItemSource workItem={workItem} />
      <GitHubWorkItemSummary projectId={workItem.projectId} workItemId={workItem.id} />
      <WorkItemConversations
        assistanceMode
        conversationIds={conversationIds}
        onOpenConversation={onOpenConversation}
      />
    </Stack>
  )
}
export default function WorkItemView(props: WorkItemViewProps): React.JSX.Element {
  const editor = useWorkItemEditor(props.workItem, props.onEdit)
  return (
    <main className="work-item-layout mx-auto w-full max-w-7xl p-4">
      <WorkItemComparison workItem={props.workItem} editor={editor} />
      <div className="work-item-sections">
        {props.workItem.archivedAt ? (
          <ArchivedDetails {...props} />
        ) : (
          <WorkItemDetails {...props} editor={editor} />
        )}
        <WorkItemTimeline
          entries={props.workItem.timeline}
          workItemId={props.workItem.archivedAt ? undefined : props.workItem.id}
        />
      </div>
    </main>
  )
}
