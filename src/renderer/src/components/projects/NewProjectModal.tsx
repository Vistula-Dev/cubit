import { ImportButton } from './ImportProjectsModal'
import { Button, Modal, Stack, Text } from '@mantine/core'
import { useState, type SubmitEvent } from 'react'
import { RepositoryCreationFields, type RepositoryCreationDraft } from './RepositoryCreationFields'
import { ProjectFormFields } from './ProjectFormFields'
import { getProjectColorSwatches } from './getProjectColorSwatches'
import type { CreateProjectRequest } from '../../../../shared/projects'
import { buttonClass } from '../controlClasses'

export type CreateProject = (
  request: CreateProjectRequest,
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

interface NewProjectModalProps {
  onImport?: () => void
  onDraftChange?: (fields: ProjectDraftChange) => void
  draft?: ProjectCreationDraft
  disabled?: boolean
  onClose: () => void
  onCreateProject: CreateProject
  opened: boolean
}

interface NewProjectFormProps {
  onImport?: () => void
  onDraftChange?: (fields: ProjectDraftChange) => void
  draft?: ProjectCreationDraft
  disabled?: boolean
  onCreateProject: CreateProject
  onCreated: () => void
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
    return await (async () => {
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
    })().finally(() => {
      setCreating(false)
    })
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
            className={buttonClass}
            loading={creating}
            loaderProps={{ color: 'var(--color-background)' }}
            type="submit"
          >
            Create
          </Button>
          {props.onImport && <ImportButton onClick={props.onImport} />}
        </Stack>
      </fieldset>
    </form>
  )
}

export function NewProjectModal({
  onImport,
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
        onImport={onImport}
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
