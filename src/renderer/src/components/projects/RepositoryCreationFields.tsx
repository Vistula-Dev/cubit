import { ActionIcon, Checkbox, TextInput, Tooltip } from '@mantine/core'
import { FolderOpenIcon } from '@phosphor-icons/react'
import { memo, useState } from 'react'
import { defaultRepositoryName, repositoryNameSchema } from '../../../../shared/repositoryCreation'
import { useSettings } from '../settings/useSettings'

export interface RepositoryCreationDraft {
  createNew: boolean
  location: string
  customName: string | null
}

function DirectoryBrowseButton({ onBrowse }: { onBrowse: () => void }): React.JSX.Element {
  return (
    <Tooltip label="Browse folders">
      <ActionIcon
        aria-label="Browse local repository folders"
        variant="transparent"
        className="!text-foreground-secondary"
        onClick={onBrowse}
      >
        <FolderOpenIcon aria-hidden />
      </ActionIcon>
    </Tooltip>
  )
}

function RepositoryDirectoryInput({
  initialLocation,
  createNew,
  onLocationChange
}: {
  initialLocation: string
  createNew: boolean
  onLocationChange?: (location: string) => void
}): React.JSX.Element {
  const [location, setLocation] = useState(initialLocation)
  const [error, setError] = useState<string | null>(null)
  const browse = async (): Promise<void> => {
    try {
      const selected = await window.api.projects.selectRepository()
      if (selected) {
        setLocation(selected)
        onLocationChange?.(selected)
      }
      setError(null)
    } catch {
      setError('The folder picker could not be opened. Enter the location manually.')
    }
  }
  return (
    <TextInput
      spellCheck={false}
      name="repositoryLocation"
      label={createNew ? 'Repository location' : 'Local repository folder'}
      description={
        createNew
          ? 'Parent folder for the new repository. ~ refers to your home directory.'
          : 'Choose an existing local Git repository.'
      }
      required
      value={location}
      error={error}
      onChange={(event) => {
        setLocation(event.currentTarget.value)
        onLocationChange?.(event.currentTarget.value)
      }}
      rightSection={<DirectoryBrowseButton onBrowse={() => void browse()} />}
    />
  )
}

function RepositoryNameInput({
  projectName,
  initialName,
  onNameChange
}: {
  projectName: string
  initialName?: string | null
  onNameChange?: (name: string) => void
}): React.JSX.Element {
  const [customName, setCustomName] = useState<string | null>(initialName ?? null)
  const name = customName ?? defaultRepositoryName(projectName)
  const valid = repositoryNameSchema.safeParse(name).success
  return (
    <TextInput
      spellCheck={false}
      name="newRepositoryName"
      label="Repository name"
      description="Name of the new folder. Git will be initialized without a commit."
      value={name}
      required
      maxLength={255}
      error={name && !valid ? 'Enter a valid folder name for Windows and Unix systems.' : undefined}
      onChange={(event) => {
        setCustomName(event.currentTarget.value)
        onNameChange?.(event.currentTarget.value)
      }}
      ref={(input) => {
        input?.setCustomValidity(valid ? '' : 'Enter a valid repository folder name.')
      }}
    />
  )
}

export const RepositoryCreationFields = memo(function RepositoryCreationFields({
  projectName,
  draft,
  onDraftChange
}: {
  projectName: string
  draft?: RepositoryCreationDraft
  onDraftChange?: (fields: Partial<RepositoryCreationDraft>) => void
}): React.JSX.Element {
  const { reply } = useSettings()
  const [createNew, setCreateNew] = useState(draft?.createNew ?? false)
  const [initialLocation, setInitialLocation] = useState(draft?.location ?? '')
  return (
    <>
      <Checkbox
        label="Create a new Git repository"
        checked={createNew}
        onChange={(event) => {
          const checked = event.currentTarget.checked
          setCreateNew(checked)
          const location = checked ? reply.settings['projects.defaultRepositoryLocation'] : ''
          setInitialLocation(location)
          onDraftChange?.({ createNew: checked, location, customName: null })
        }}
        classNames={{
          input: '!bg-background-secondary !border-foreground-secondary',
          icon: '!text-foreground',
          label: '!text-foreground'
        }}
      />
      <RepositoryDirectoryInput
        key={String(createNew)}
        createNew={createNew}
        onLocationChange={(location) => onDraftChange?.({ location })}
        initialLocation={initialLocation}
      />
      {createNew && (
        <RepositoryNameInput
          projectName={projectName}
          initialName={draft?.customName}
          onNameChange={(customName) => onDraftChange?.({ customName })}
        />
      )}
    </>
  )
})
