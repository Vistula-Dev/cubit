import { ActionIcon, Button, Card, Modal, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { ArrowRightIcon, ChatCircleTextIcon, FolderOpenIcon, PlusIcon } from '@phosphor-icons/react'
import { useState, type SubmitEvent } from 'react'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { getProjectColorSwatches } from '@renderer/utils/getProjectColorSwatches'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import type { ProjectRequest } from '../../../shared/projects'

interface ProjectsViewProps {
  onCreateProject: (request: ProjectRequest) => Promise<string | null>
  onOpenChat: () => void
  onOpenProject: (project: Project) => void
  projects: Project[]
}

interface NewProjectModalProps {
  onClose: () => void
  onCreateProject: ProjectsViewProps['onCreateProject']
  opened: boolean
}

interface NewProjectFormProps {
  onCreateProject: ProjectsViewProps['onCreateProject']
  onCreated: () => void
}

interface ProjectCardProps {
  onOpenProject: (project: Project) => void
  project: Project
}

interface ProjectCreationFieldsProps {
  color: string
  description: string
  error: string | null
  name: string
  onColorChange: (color: string) => void
  onDescriptionChange: (description: string) => void
  onNameChange: (name: string) => void
  onRepositoryLocationChange: (repositoryLocation: string) => void
  onSelectRepository: () => void
  repositoryLocation: string
}

function ProjectCard({ onOpenProject, project }: ProjectCardProps): React.JSX.Element {
  return (
    <Card
      className="relative w-full cursor-pointer transition-transform hover:-translate-y-0.5 hover:shadow-lg"
      component="button"
      onClick={() => onOpenProject(project)}
      padding="md"
      style={{ backgroundColor: 'var(--color-background-secondary)', borderColor: project.color }}
      withBorder
    >
      <Text fw={700} style={{ color: project.color }} ta="left">
        {project.name}
      </Text>
      {project.description && (
        <Text mt="xs" ta="justify">
          {truncateDescription(project.description, projectDescriptionLimit)}
        </Text>
      )}
      <ArrowRightIcon aria-hidden className="absolute top-4 right-4" />
    </Card>
  )
}

function ProjectCreationFields({
  color,
  description,
  error,
  name,
  onColorChange,
  onDescriptionChange,
  onNameChange,
  onRepositoryLocationChange,
  onSelectRepository,
  repositoryLocation
}: ProjectCreationFieldsProps): React.JSX.Element {
  return (
    <>
      <ProjectFormFields
        color={color}
        description={description}
        name={name}
        onColorChange={onColorChange}
        onDescriptionChange={onDescriptionChange}
        onNameChange={onNameChange}
      />
      <TextInput
        description="Choose an existing local Git repository."
        error={Boolean(error)}
        label="Local repository folder"
        onChange={(event) => onRepositoryLocationChange(event.currentTarget.value)}
        required
        rightSection={
          <ActionIcon
            aria-label="Browse local repository folders"
            onClick={onSelectRepository}
            style={{ color: 'var(--color-foreground-secondary)' }}
            variant="transparent"
          >
            <FolderOpenIcon aria-hidden />
          </ActionIcon>
        }
        value={repositoryLocation}
      />
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}

function NewProjectForm({ onCreateProject, onCreated }: NewProjectFormProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const projectColorSwatches = getProjectColorSwatches()
  const [color, setColor] = useState(projectColorSwatches[0])
  const [repositoryLocation, setRepositoryLocation] = useState('')
  const [repositoryLocationError, setRepositoryLocationError] = useState<string>()
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const close = (): void => {
    setName('')
    setDescription('')
    setColor(projectColorSwatches[0])
    setRepositoryLocation('')
    setRepositoryLocationError(undefined)
    onClose()
  }

  const selectRepository = async (): Promise<void> => {
    const location = await window.api.projects.selectRepository()
    if (location) {
      setRepositoryLocation(location)
      setError(null)
    }
  }

  const createProject = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setCreating(true)
    setError(null)
    const failure = await onCreateProject({
      action: 'create',
      name,
      description,
      color,
      repositoryLocation
    })
    setCreating(false)
    if (failure) setError(failure)
    else onCreated()
  }

  return (
    <form onSubmit={createProject}>
      <Stack>
        <ProjectCreationFields
          color={color}
          description={description}
          error={error}
          name={name}
          onColorChange={setColor}
          onDescriptionChange={setDescription}
          onNameChange={setName}
          onRepositoryLocationChange={(repositoryLocation) => {
            setRepositoryLocation(repositoryLocation)
            setError(null)
          }}
          onSelectRepository={() => void selectRepository()}
          repositoryLocation={repositoryLocation}
        />
        <Button loading={creating} type="submit">
          Create
        </Button>
      </Stack>
    </form>
  )
}

function NewProjectModal({
  onClose,
  onCreateProject,
  opened
}: NewProjectModalProps): React.JSX.Element {
  return (
    <Modal
      centered
      onClose={onClose}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="New Project"
    >
      <NewProjectForm key={String(opened)} onCreateProject={onCreateProject} onCreated={onClose} />
    </Modal>
  )
}

function ProjectsView({
  onCreateProject,
  onOpenChat,
  onOpenProject,
  projects
}: ProjectsViewProps): React.JSX.Element {
  const [opened, { close, open }] = useDisclosure(false)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <Button leftSection={<ChatCircleTextIcon aria-hidden />} onClick={onOpenChat}>
          Conversations
        </Button>
        <Title order={1}>My projects</Title>
        {projects.map((project) => (
          <ProjectCard key={project.id} onOpenProject={onOpenProject} project={project} />
        ))}
        <Button
          className="hover:!bg-background-secondary"
          leftSection={<PlusIcon aria-hidden size={16} />}
          onClick={open}
          style={{ color: 'var(--color-foreground-secondary)' }}
          variant="transparent"
        >
          New Project
        </Button>
      </Stack>
      <NewProjectModal onClose={close} onCreateProject={onCreateProject} opened={opened} />
    </main>
  )
}

export default ProjectsView
