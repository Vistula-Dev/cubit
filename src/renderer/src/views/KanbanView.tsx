import { ActionIcon, Box, Button, Group, Modal, Stack, Text, Title } from '@mantine/core'
import { ArrowLeftIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { CreateWorkItemModal } from '@renderer/components/CreateWorkItemModal'
import { EditWorkItemModal } from '@renderer/components/EditWorkItemModal'
import KanbanBoard from '@renderer/components/KanbanBoard'
import { type KanbanColumnId, type KanbanItemOrder } from '@renderer/models/kanban'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { WorkItem } from '@renderer/models/WorkItem'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import { useState, type SubmitEvent } from 'react'

interface KanbanViewProps {
  onCreateWorkItem: (name: string, description: string, assistanceMode: boolean) => void
  onDeleteProject: () => void
  onEditProject: (name: string, description: string, color: string) => void
  onEditWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  onMoveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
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
  const [deletingProject, setDeletingProject] = useState(false)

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
          {deletingProject ? (
            <Stack gap="xs">
              <Text>
                Delete this project permanently? This will also discard all associated work items
                and runs.
              </Text>
              <Group>
                <Button
                  className="bg-danger text-foreground hover:!bg-danger"
                  onClick={onDeleteProject}
                  type="button"
                >
                  Confirm Delete
                </Button>
                <Button
                  onClick={() => setDeletingProject(false)}
                  style={{ color: 'var(--color-foreground-secondary)' }}
                  type="button"
                  variant="outline"
                >
                  Cancel
                </Button>
              </Group>
            </Stack>
          ) : (
            <Button
              className="bg-danger text-foreground hover:!bg-danger"
              onClick={() => setDeletingProject(true)}
              type="button"
            >
              Delete Project
            </Button>
          )}
        </Stack>
      </form>
    </Modal>
  )
}

function KanbanView({
  onCreateWorkItem,
  onDeleteProject,
  onEditProject,
  onEditWorkItem,
  onMoveWorkItem,
  onReturnToProjects,
  project,
  workItems
}: KanbanViewProps): React.JSX.Element {
  const [descriptionExpanded, setDescriptionExpanded] = useState(false)
  const [creatingWorkItem, setCreatingWorkItem] = useState(false)
  const [editingProject, setEditingProject] = useState(false)
  const [editingWorkItem, setEditingWorkItem] = useState<WorkItem | null>(null)

  return (
    <main className="mx-auto w-full max-w-7xl">
      <Stack gap="xs">
        <Button
          className="w-fit self-start hover:!bg-background-secondary"
          leftSection={<ArrowLeftIcon aria-hidden size={16} />}
          onClick={onReturnToProjects}
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          Return to My Projects
        </Button>
        <header>
          <Group gap="xs">
            <Title order={1} style={{ color: project.color }}>
              {project.name}
            </Title>
            <ActionIcon
              aria-label="Edit project"
              onClick={() => setEditingProject(true)}
              style={{ color: 'var(--color-foreground-secondary)' }}
              variant="transparent"
            >
              <PencilSimpleIcon size={20} weight="bold" />
            </ActionIcon>
          </Group>
          {project.description && (
            <>
              <Text mt="xs" ta="justify">
                {descriptionExpanded
                  ? project.description
                  : truncateDescription(project.description, projectDescriptionLimit)}
              </Text>
              {project.description.length > projectDescriptionLimit && (
                <Button
                  className="hover:!bg-background-secondary"
                  onClick={() => setDescriptionExpanded((expanded) => !expanded)}
                  size="compact-sm"
                  style={{ color: 'var(--color-foreground)' }}
                  variant="transparent"
                >
                  {descriptionExpanded ? 'Show less' : 'Show more'}
                </Button>
              )}
            </>
          )}
        </header>
      </Stack>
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
