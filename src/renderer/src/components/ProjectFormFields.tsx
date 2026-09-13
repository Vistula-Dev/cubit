import { Button, Group, Textarea, TextInput } from '@mantine/core'
import { ProjectColorInput } from '@renderer/components/ProjectColorInput'

interface ProjectFormFieldsProps {
  color: string
  description: string
  descriptionMinRows?: number
  name: string
  nameError?: string
  onDescriptionChange: (description: string) => void
  onColorChange: (color: string) => void
  onNameChange: (name: string) => void
  onRepositoryLocationChange: (repositoryLocation: string) => void
  repositoryLocation: string
  repositoryLocationError?: string
}

export function ProjectFormFields({
  color,
  description,
  descriptionMinRows = 4,
  name,
  nameError,
  onDescriptionChange,
  onColorChange,
  onNameChange,
  onRepositoryLocationChange,
  repositoryLocation,
  repositoryLocationError
}: ProjectFormFieldsProps): React.JSX.Element {
  return (
    <>
      <Group align="end" wrap="nowrap">
        <TextInput
          className="flex-1"
          error={nameError}
          label="Name"
          onChange={(event) => onNameChange(event.currentTarget.value)}
          required
          value={name}
        />
        <ProjectColorInput color={color} onChange={onColorChange} />
      </Group>
      <Textarea
        autosize
        label="Description"
        minRows={descriptionMinRows}
        onChange={(event) => onDescriptionChange(event.currentTarget.value)}
        value={description}
      />
      <Group align="end" wrap="nowrap">
        <TextInput
          className="flex-1"
          error={repositoryLocationError}
          label="Git repository"
          onChange={(event) => onRepositoryLocationChange(event.currentTarget.value)}
          required
          value={repositoryLocation}
        />
        <Button
          onClick={() =>
            void window.api.repository.select().then((location) => {
              if (location) onRepositoryLocationChange(location)
            })
          }
          type="button"
          variant="default"
        >
          Browse
        </Button>
      </Group>
    </>
  )
}
