import {
  ActionIcon,
  Box,
  Button,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { ArrowLeftIcon, ChatCircleTextIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { BackButton } from '@renderer/components/BackButton'
import { CreateWorkItemModal } from '@renderer/components/CreateWorkItemModal'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { EditWorkItemModal } from '@renderer/components/EditWorkItemModal'
import KanbanBoard from '@renderer/components/KanbanBoard'
import { type KanbanColumnId, type KanbanItemOrder } from '@renderer/models/kanban'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { WorkItem } from '@renderer/models/WorkItem'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import { AutomationView } from '@renderer/views/AutomationView'
import { useState, type SubmitEvent } from 'react'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'
import ConversationView from './ConversationView'

interface KanbanViewProps {
  agentRuns: ExecutionProposalRunSnapshot[]
  onCancelAgentRun: (runId: string) => void
  onCreateWorkItem: (name: string, description: string, assistanceMode: boolean) => void
  onDeleteProject: () => void
  onDeleteWorkItem: (workItem: WorkItem) => void
  onEditProject: (
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  )  => Promise<void>
  onEditProject: (name: string, description: string, color: string) => Promise<void>
  onEditWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<void>
  onMoveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  onReturnToProjects: () => void
  project: Project
  workItems: WorkItem[]
}

interface EditProjectModalProps {
  onClose: () => void
  onDeleteProject: () => void
  onEditProject: (
    name: string,
    description: string,
    color: string,
    repositoryLocation: string
  ) => void
  opened: boolean
  project: Project
}

interface ProjectHeaderProps {
  onConversation: () => void
  onEdit: () => void
  onReturn: () => void
  project: Project
}

type ProjectViewMode = 'kanban' | 'automation'

function EditProjectModal({
  onClose,
  onDeleteProject,
  onEditProject,
  opened,
  project
}: EditProjectModalProps): React.JSX.Element {
  const [name, setName] = useState(project.name)
  const [nameError, setNameError] = useState<string>()
  const [description, setDescription] = useState(project.description)
  const [color, setColor] = useState(project.color)
  const [repositoryLocation, setRepositoryLocation] = useState(project.repositoryLocation ?? '')
  const [repositoryLocationError, setRepositoryLocationError] = useState<string>()

  const close = (): void => {
    setNameError(undefined)
    onClose()
  }

  const updateProject = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Project name is required')
      return
    }

    const error = await window.api.repository.validate(repositoryLocation.trim())
    if (error) {
      setRepositoryLocationError(error)
      return
    }
    onEditProject(name, description, color, repositoryLocation.trim())
    onClose()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="Edit Project"
    >
      <form onSubmit={updateProject}>
        <Stack>
          <ProjectFormFields
            color={color}
            description={description}
            descriptionMinRows={6}
            name={name}
            nameError={nameError}
            onDescriptionChange={setDescription}
            onColorChange={setColor}
            onNameChange={(nextName) => {
              setName(nextName)
              setNameError(undefined)
            }}
            onRepositoryLocationChange={(location) => {
              setRepositoryLocation(location)
              setRepositoryLocationError(undefined)
            }}
            repositoryLocation={repositoryLocation}
            repositoryLocationError={repositoryLocationError}
          />
          <Button type="submit">Update Project</Button>
          <DeleteConfirmationControl
            confirmationText="Delete this project permanently? This will also discard all associated work items and runs."
            label="Delete Project"
            onDelete={onDeleteProject}
          />
        </Stack>
      </form>
    </Modal>
  )
}

function ProjectDescription({ description }: { description: string }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)

  return (
    <>
      <Text mt="xs" ta="justify">
        {expanded ? description : truncateDescription(description, projectDescriptionLimit)}
      </Text>
      {description.length > projectDescriptionLimit && (
        <Button
          className="hover:!bg-background-secondary"
          onClick={() => setExpanded((current) => !current)}
          size="compact-sm"
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      )}
    </>
  )
}

function ProjectHeader({
  onConversation,
  onEdit,
  onReturn,
  project
}: ProjectHeaderProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <BackButton onClick={onReturn}>Return to My Projects</BackButton>
      <header>
        <Group gap="xs">
          <Title order={1} style={{ color: project.color }}>
            {project.name}
          </Title>
          <ActionIcon
            aria-label="Edit project"
            onClick={onEdit}
            style={{ color: 'var(--color-foreground-secondary)' }}
            variant="transparent"
          >
            <PencilSimpleIcon size={20} weight="bold" />
          </ActionIcon>
        </Group>
        {project.description && <ProjectDescription description={project.description} />}
        <Button leftSection={<ChatCircleTextIcon aria-hidden />} mt="md" onClick={onConversation}>
          Open Conversation
        </Button>
      </header>
    </Stack>
  )
}

function KanbanView({
  agentRuns,
  onCancelAgentRun,
  onCreateWorkItem,
  onDeleteProject,
  onDeleteWorkItem,
  onEditProject,
  onEditWorkItem,
  onMoveWorkItem,
  onGenerateExecutionProposal,
  onReturnToProjects,
  project,
  workItems
}: KanbanViewProps): React.JSX.Element {
  const [creatingWorkItem, setCreatingWorkItem] = useState(false)
  const [showingConversation, setShowingConversation] = useState(true)
  const [editingProject, setEditingProject] = useState(false)
  const [editingWorkItem, setEditingWorkItem] = useState<WorkItem | null>(null)
  const [viewMode, setViewMode] = useState<ProjectViewMode>('kanban')

  if (showingConversation)
    return <ConversationView onBack={() => setShowingConversation(false)} project={project} />

  return (
    <main className="mx-auto w-full max-w-7xl">
      <ProjectHeader
        onConversation={() => setShowingConversation(true)}
        onEdit={() => setEditingProject(true)}
        onReturn={onReturnToProjects}
        project={project}
      />
      <Group justify="flex-end" mt="md">
        <SegmentedControl
          aria-label="Project view"
          data={[
            { label: 'Kanban', value: 'kanban' },
            { label: 'Automation', value: 'automation' }
          ]}
          onChange={(value) => setViewMode(value as ProjectViewMode)}
          styles={{
            indicator: { backgroundColor: 'var(--color-background)' },
            label: { color: 'var(--color-foreground)' },
            root: { backgroundColor: 'var(--color-background-secondary)' }
          }}
          value={viewMode}
        />
      </Group>
      <Box mt="md" pt="xs" style={{ borderTop: `2px solid ${project.color}` }}>
        {viewMode === 'kanban' ? (
          <KanbanBoard
            onCreateWorkItem={() => setCreatingWorkItem(true)}
            onMoveWorkItem={onMoveWorkItem}
            onOpenWorkItem={setEditingWorkItem}
            workItems={workItems}
          />
        ) : (
          <AutomationView
            agentRuns={agentRuns}
            hasRepository={Boolean(project.repositoryLocation)}
            onCancelAgentRun={onCancelAgentRun}
            onGenerateExecutionProposal={(workItem, provider, model) =>
              onGenerateExecutionProposal(
                workItem,
                workItem.name,
                workItem.description,
                provider,
                model
              )
            }
            workItems={workItems}
          />
        )}
      </Box>
      <EditProjectModal
        onClose={() => setEditingProject(false)}
        onDeleteProject={onDeleteProject}
        onEditProject={onEditProject}
        opened={editingProject}
        project={project}
      />
      <CreateWorkItemModal
        onClose={() => setCreatingWorkItem(false)}
        onCreate={onCreateWorkItem}
        opened={creatingWorkItem}
      />
      {editingWorkItem && (
        <EditWorkItemModal
          activeRun={agentRuns.find(({ workItemId }) => workItemId === editingWorkItem.id) ?? null}
          anotherRunActive={agentRuns.some(
            ({ status, workItemId }) => status === 'running' && workItemId !== editingWorkItem.id
          )}
          hasRepository={Boolean(project.repositoryLocation)}
          key={editingWorkItem.id}
          onCancelAgentRun={onCancelAgentRun}
          onClose={() => setEditingWorkItem(null)}
          onDelete={() => {
            onDeleteWorkItem(editingWorkItem)
            setEditingWorkItem(null)
          }}
          onEdit={(name, description, assistanceMode) =>
            onEditWorkItem(editingWorkItem, name, description, assistanceMode)
          }
          onGenerateExecutionProposal={(name, description, provider, model) =>
            onGenerateExecutionProposal(editingWorkItem, name, description, provider, model)
          }
          opened
          workItem={editingWorkItem}
        />
      )}
    </main>
  )
}

export default KanbanView
