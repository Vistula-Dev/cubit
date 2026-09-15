import { ActionIcon, Box, Button, Group, Modal, Stack, Text, Title } from '@mantine/core'
import { ChatCircleTextIcon, PencilSimpleIcon } from '@phosphor-icons/react'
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
import { useState, type SubmitEvent } from 'react'
import ConversationView from './ConversationView'

interface KanbanViewProps {
  onCreateWorkItem: (name: string, description: string, assistanceMode: boolean) => Promise<void>
  onDeleteProject: () => Promise<void>
  onDeleteWorkItem: (workItem: WorkItem) => Promise<void>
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
  onEditProject: (name: string, description: string, color: string) => void
  opened: boolean
  project: Project
}

interface ProjectHeaderProps {
  onConversation: () => void
  onEdit: () => void
  onReturn: () => void
  project: Project
}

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

  const close = (): void => {
    const nextName = name.trim() ? name : project.name
    setName(nextName)
    setNameError(undefined)
    onEditProject(nextName, description, color)
    onClose()
  }

  const updateProject = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Project name is required')
      return
    }

    onEditProject(name, description, color)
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
  onCreateWorkItem,
  onDeleteProject,
  onDeleteWorkItem,
  onEditProject,
  onEditWorkItem,
  onMoveWorkItem,
  onReturnToProjects,
  project,
  workItems
}: KanbanViewProps): React.JSX.Element {
  const [creatingWorkItem, setCreatingWorkItem] = useState(false)
  const [showingConversation, setShowingConversation] = useState(true)
  const [editingProject, setEditingProject] = useState(false)
  const [editingWorkItem, setEditingWorkItem] = useState<WorkItem | null>(null)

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
      <Box mt="md" pt="xs" style={{ borderTop: `2px solid ${project.color}` }}>
        <KanbanBoard
          onCreateWorkItem={() => setCreatingWorkItem(true)}
          onMoveWorkItem={onMoveWorkItem}
          onOpenWorkItem={setEditingWorkItem}
          workItems={workItems}
        />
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
          key={editingWorkItem.id}
          onClose={() => setEditingWorkItem(null)}
          onDelete={() => {
            onDeleteWorkItem(editingWorkItem)
            setEditingWorkItem(null)
          }}
          onEdit={(name, description, assistanceMode) =>
            onEditWorkItem(editingWorkItem, name, description, assistanceMode)
          }
          opened
          workItem={editingWorkItem}
        />
      )}
    </main>
  )
}

export default KanbanView
