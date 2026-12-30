import { ImportButton } from './ImportProjectsModal'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState, type SubmitEvent } from 'react'
import { RepositoryCreationFields, type RepositoryCreationDraft } from './RepositoryCreationFields'
import { ProjectFormFields } from './ProjectFormFields'
import { getProjectColorSwatches } from './getProjectColorSwatches'
import type { CreateProjectRequest, RepositoryRecovery } from '../../../../shared/projects'
import { buttonClass, secondaryClass } from '../controlClasses'

export interface ProjectCreationFailure {
  error: string
  /** How to go on with the folder that is already there. */
  recovery?: RepositoryRecovery
}

export type CreateProject = (
  request: CreateProjectRequest,
  onCreated?: (projectId: string) => void
) => Promise<ProjectCreationFailure | null>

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
  failure: ProjectCreationFailure | null
  name: string
  onColorChange: (color: string) => void
  onDescriptionChange: (description: string) => void
  onNameChange: (name: string) => void
  onRecover: (form: HTMLFormElement, recovery: RepositoryRecovery) => void
}

const recoveryLabels: Record<RepositoryRecovery, string> = {
  use: 'Use this repository',
  initialize: 'Create the repository here'
}

function CreationFailure({
  error,
  recovery,
  onRecover
}: ProjectCreationFailure & Pick<ProjectCreationFieldsProps, 'onRecover'>): React.JSX.Element {
  return (
    <Group gap="xs">
      <Text role="alert">{error}</Text>
      {recovery && (
        <Button
          className={secondaryClass}
          onClick={({ currentTarget: { form } }) => {
            if (form?.reportValidity()) onRecover(form, recovery)
          }}
          type="button"
        >
          {recoveryLabels[recovery]}
        </Button>
      )}
    </Group>
  )
}

function ProjectCreationFields({
  color,
  description,
  failure,
  name,
  onColorChange,
  onDescriptionChange,
  onNameChange,
  onRecover,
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
      {failure && <CreationFailure {...failure} onRecover={onRecover} />}
    </>
  )
}

interface ProjectCreationForm extends ProjectCreationFieldsProps {
  creating: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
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
  const [failure, setFailure] = useState<ProjectCreationFailure | null>(null)
  const [creating, setCreating] = useState(false)

  const createProject = async (
    form: HTMLFormElement,
    recovery?: RepositoryRecovery
  ): Promise<void> => {
    const data = new FormData(form)
    const newRepositoryName = data.get('newRepositoryName')
    setCreating(true)
    setFailure(null)
    return await (async () => {
      const failed = await onCreateProject({
        action: 'create',
        name,
        description,
        color,
        repositoryLocation: String(data.get('repositoryLocation') ?? ''),
        ...(typeof newRepositoryName === 'string' ? { newRepositoryName, recovery } : {})
      })
      if (failed) setFailure(failed)
      else onCreated()
    })().finally(() => {
      setCreating(false)
    })
  }
  return {
    name,
    description,
    color,
    failure,
    creating,
    repository: draft?.repository,
    // A recovery belongs to the folder that was refused, which these fields name.
    onRepositoryChange: (repository) => {
      setFailure(null)
      onDraftChange?.({ repository })
    },
    onNameChange: (value) => {
      setName(value)
      setFailure(null)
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
    onRecover: (form, recovery) => void createProject(form, recovery),
    onSubmit: (event) => {
      event.preventDefault()
      void createProject(event.currentTarget)
    }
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
