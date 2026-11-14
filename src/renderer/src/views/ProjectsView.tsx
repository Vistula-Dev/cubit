import { Button, Card, Modal, Stack, Text, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { ArrowRightIcon, ChatCircleTextIcon, PlusIcon } from '@phosphor-icons/react'
import { useState, type SubmitEvent } from 'react'
import {
  RepositoryCreationFields,
  type RepositoryCreationDraft
} from '../components/RepositoryCreationFields'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { getProjectColorSwatches } from '@renderer/utils/getProjectColorSwatches'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import type { ProjectRequest } from '../../../shared/projects'
import { ideaButtonClass } from '../utils/ideaForms'

export type CreateProject = (
  request: ProjectRequest,
  onCreated?: (projectId: string) => void
) => Promise<string | null>

export interface ProjectCreationDraft {
  name: string
  description: string
  color: string
  repository: RepositoryCreationDraft
}

export type ProjectDraftChange = Partial<Omit<ProjectCreationDraft, 'repository'>> & {
  repository?: Partial<RepositoryCreationDraft>
}

interface ProjectsViewProps {
  onCreateProject: CreateProject
  onOpenChat: () => void
  onOpenProject: (project: Project) => void
  projects: Project[]
}

interface NewProjectModalProps {
  onDraftChange?: (fields: ProjectDraftChange) => void
  draft?: ProjectCreationDraft
  disabled?: boolean
  onClose: () => void
  onCreateProject: ProjectsViewProps['onCreateProject']
  opened: boolean
}

interface NewProjectFormProps {
  onDraftChange?: (fields: ProjectDraftChange) => void
  draft?: ProjectCreationDraft
  disabled?: boolean
  onCreateProject: ProjectsViewProps['onCreateProject']
  onCreated: () => void
}

interface ProjectCardProps {
  onOpenProject: (project: Project) => void
  project: Project
}

interface ProjectCreationFieldsProps {
  onRepositoryChange?: (fields: Partial<RepositoryCreationDraft>) => void
  repository?: RepositoryCreationDraft
  color: string
  description: string
  error: string | null
  name: string
  onColorChange: (color: string) => void
  onDescriptionChange: (description: string) => void
  onNameChange: (name: string) => void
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
  repository,
  onRepositoryChange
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
      <RepositoryCreationFields
        projectName={name}
        draft={repository}
        onDraftChange={onRepositoryChange}
      />
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}

interface ProjectCreationForm extends ProjectCreationFieldsProps {
  creating: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => Promise<void>
}

function useProjectCreation({
  onCreateProject,
  onCreated,
  draft,
  onDraftChange
}: NewProjectFormProps): ProjectCreationForm {
  const [name, setName] = useState(draft?.name ?? '')
  const [description, setDescription] = useState(draft?.description ?? '')
  const projectColorSwatches = getProjectColorSwatches()
  const [color, setColor] = useState(draft?.color ?? projectColorSwatches[0])
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const createProject = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const newRepositoryName = data.get('newRepositoryName')
    setCreating(true)
    setError(null)
    try {
      const failure = await onCreateProject({
        action: 'create',
        name,
        description,
        color,
        repositoryLocation: String(data.get('repositoryLocation') ?? ''),
        ...(typeof newRepositoryName === 'string' ? { newRepositoryName } : {})
      })
      if (failure) setError(failure)
      else onCreated()
    } catch {
      setError('Project creation failed. Please try again.')
    } finally {
      setCreating(false)
    }
  }
  return {
    name,
    description,
    color,
    error,
    creating,
    repository: draft?.repository,
    onRepositoryChange: (repository) => onDraftChange?.({ repository }),
    onNameChange: (value) => {
      setName(value)
      onDraftChange?.({ name: value })
    },
    onDescriptionChange: (value) => {
      setDescription(value)
      onDraftChange?.({ description: value })
    },
    onColorChange: (value) => {
      setColor(value)
      onDraftChange?.({ color: value })
    },
    onSubmit: createProject
  }
}

function NewProjectForm(props: NewProjectFormProps): React.JSX.Element {
  const { creating, onSubmit, ...fields } = useProjectCreation(props)

  return (
    <form onSubmit={onSubmit}>
      <fieldset disabled={creating || props.disabled} className="m-0 min-w-0 border-0 p-0">
        <Stack>
          <ProjectCreationFields {...fields} />
          <Button
            className={ideaButtonClass}
            loading={creating}
            loaderProps={{ color: 'var(--color-background)' }}
            type="submit"
          >
            Create
          </Button>
        </Stack>
      </fieldset>
    </form>
  )
}

export function NewProjectModal({
  onClose,
  onCreateProject,
  opened,
  draft,
  disabled,
  onDraftChange
}: NewProjectModalProps): React.JSX.Element {
  return (
    <Modal
      centered
      onClose={onClose}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="New Project"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: 'sidebar-button'
      }}
    >
      <NewProjectForm
        key={String(opened)}
        onCreateProject={onCreateProject}
        onCreated={onClose}
        draft={draft}
        onDraftChange={onDraftChange}
        disabled={disabled}
      />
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
